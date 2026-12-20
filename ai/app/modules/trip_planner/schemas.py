from datetime import date, timedelta
from typing import Annotated, Literal
from pydantic import Field, model_validator
from app.modules.recommendation.schemas import Contract, Identifier, Text


def minutes(value):
    h, m = map(int, value.split(":"))
    return 60*h+m


class TimeWindow(Contract):
    start: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")

    @model_validator(mode="after")
    def ordered(self):
        if minutes(self.start) >= minutes(self.end):
            raise ValueError("Khung giờ phải kết thúc sau bắt đầu, không qua đêm")
        return self


class Coordinate(Contract):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


OpeningDay = Annotated[list[TimeWindow], Field(max_length=8)]


class TripRequest(Contract):
    user_id: Identifier
    city: Text
    start_date: date
    days: int = Field(ge=1, le=14)
    party_size: int = Field(1, ge=1, le=100)
    preferences: list[Text] | None = Field(None, max_length=30)
    duration_focus: list[Text] | None = Field(None,max_length=10)
    visit_duration_mode: Literal['fixed','adaptive'] = 'fixed'
    rebalance_visit_durations: bool = False
    excluded_preferences: list[Text] = Field(default_factory=list, max_length=30)
    avoided_preferences: list[Text] = Field(default_factory=list,max_length=30)
    preference_weights: dict[str,float] = Field(default_factory=dict,max_length=30)
    free_only: bool = False
    min_visit_minutes: int | None = Field(None,ge=10,le=720)
    max_leg_distance_km: float | None = Field(None,gt=0,le=1000)
    unresolved_constraints: list[Text] = Field(default_factory=list,max_length=30)
    query: str | None = Field(None, min_length=1, max_length=2000)
    stops_per_day: int = Field(3, ge=1, le=30)
    fill_day: bool = False
    day_stop_limits: dict[int,int] = Field(default_factory=dict,max_length=14)
    day_activity_limits: dict[int,int] = Field(default_factory=dict,max_length=14)
    day_start_place_ids: dict[int,Identifier] = Field(default_factory=dict,max_length=14)
    include_types: list[Literal["Attraction", "Restaurant"]] = Field(default_factory=lambda: ["Attraction", "Restaurant"], min_length=1, max_length=2)
    daily_window: TimeWindow = Field(default_factory=lambda: TimeWindow(start="09:00", end="18:00"))
    day_windows: dict[int, TimeWindow] = Field(default_factory=dict, max_length=14)
    breaks: list[TimeWindow] = Field(default_factory=lambda: [TimeWindow(start="12:00", end="13:00")], max_length=5)
    meal_windows: dict[Literal['lunch','dinner'],TimeWindow] = Field(default_factory=lambda:{'lunch':TimeWindow(start='11:30',end='13:30'),'dinner':TimeWindow(start='18:00',end='20:00')})
    meal_start_times: dict[Literal['lunch','dinner'],str] = Field(default_factory=dict)
    meal_break_is_rest: bool = False
    start_location: Coordinate | None = None
    end_location: Coordinate | None = None
    return_to_start: bool = False
    transport: Literal["driving", "walking", "cycling"] = "driving"
    allow_estimated_routes: bool = True
    routing_provider: Literal['configured','osrm','ors','mapbox'] = 'configured'
    max_daily_activity_minutes: int = Field(480,ge=30,le=1440)
    activity_budget_mode: Literal['auto','explicit'] = 'explicit'
    travel_pace: Literal['relaxed','balanced','explore','custom'] | None = None
    candidate_limit: int = Field(40,ge=10,le=80)
    distance_weight: float = Field(.3,ge=0,le=1)
    duration_weight: float = Field(.7,ge=0,le=1)
    optimizer: Literal['nearest_neighbor','greedy_insertion','greedy_2opt'] = 'greedy_2opt'
    selected_place_ids: list[Identifier] = Field(default_factory=list,max_length=80)
    max_daily_distance_km: float | None = Field(None, gt=0, le=1000)
    max_leg_minutes: int | None = Field(None, gt=0, le=600)
    max_origin_minutes: int | None = Field(None,gt=0,le=600)
    required_place_ids: list[Identifier] = Field(default_factory=list, max_length=80)
    optional_place_ids: list[Identifier] = Field(default_factory=list,max_length=80)
    excluded_place_ids: list[Identifier] = Field(default_factory=list, max_length=500)
    duration_overrides: dict[Identifier, int] = Field(default_factory=dict, max_length=80)
    opening_overrides: dict[Identifier, dict[Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"], OpeningDay]] = Field(default_factory=dict, max_length=80)
    visit_windows: dict[Identifier, TimeWindow] = Field(default_factory=dict, max_length=80)

    @model_validator(mode="after")
    def constraints(self):
        self.meal_windows={'lunch':TimeWindow(start='11:30',end='13:30'),'dinner':TimeWindow(start='18:00',end='20:00'),**self.meal_windows}
        if any(not __import__('math').isfinite(v) or v<0 or v>1 for v in self.preference_weights.values()) or (self.preference_weights and sum(self.preference_weights.values())<=0):
            raise ValueError('Preference weights must be finite in [0,1], with a positive sum')
        for value in self.meal_start_times.values():
            if not __import__('re').fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',value):raise ValueError('Meal start time must use HH:MM')
        if 'breaks' in self.model_fields_set and 'meal_break_is_rest' not in self.model_fields_set:
            self.meal_break_is_rest=True
        try:
            self.start_date+timedelta(days=self.days-1)
        except OverflowError as exc:
            raise ValueError("Ngày kết thúc vượt phạm vi lịch hợp lệ") from exc
        if len(set(self.include_types)) != len(self.include_types):
            raise ValueError("include_types không được trùng")
        if self.return_to_start and self.start_location is None:
            raise ValueError("return_to_start cần start_location")
        if self.max_origin_minutes is not None and self.start_location is None:raise ValueError('Origin time limit requires an exact start_location')
        if self.return_to_start and self.end_location is not None:raise ValueError('Choose end_location or return_to_start, not both')
        if self.distance_weight+self.duration_weight<=0:raise ValueError('Route objective weights cannot both be zero')
        rests=sorted((minutes(b.start),minutes(b.end)) for b in self.breaks)
        if any(rests[i][1]>rests[i+1][0] for i in range(len(rests)-1)):raise ValueError('Break intervals must not overlap')
        if len(set(self.selected_place_ids))!=len(self.selected_place_ids):raise ValueError('selected_place_ids cannot repeat')
        if set(self.selected_place_ids)&set(self.excluded_place_ids):raise ValueError('Selected places cannot also be excluded')
        if any(day < 1 or day > self.days for day in self.day_windows):
            raise ValueError("day_windows phải nằm trong số ngày chuyến đi")
        if any(day<1 or day>self.days or count<1 or count>30 for day,count in self.day_stop_limits.items()):raise ValueError('day_stop_limits must contain valid days and 1–30 stops')
        if any(day<1 or day>self.days or value<30 or value>1440 for day,value in self.day_activity_limits.items()):raise ValueError('Invalid per-day activity budget')
        if any(day<1 or day>self.days for day in self.day_start_place_ids):raise ValueError('Invalid first-stop day')
        if any(v < 10 or v > 720 for v in self.duration_overrides.values()):
            raise ValueError("Thời lượng override phải trong [10,720] phút")
        if len(set(self.required_place_ids)) != len(self.required_place_ids):
            raise ValueError("required_place_ids không được trùng")
        if set(self.required_place_ids) & set(self.excluded_place_ids):
            raise ValueError("Không thể vừa yêu cầu vừa loại cùng một địa điểm")
        return self

    def stop_limit(self, day):
        return self.day_stop_limits.get(day,30 if self.fill_day else self.stops_per_day)

    def activity_limit(self,day):
        if day in self.day_activity_limits:return self.day_activity_limits[day]
        if self.activity_budget_mode=='explicit':return self.max_daily_activity_minutes
        window=self.day_windows.get(day,self.daily_window)
        start,end=minutes(window.start),minutes(window.end)
        return max(0,end-start-sum(max(0,min(end,minutes(b.end))-max(start,minutes(b.start))) for b in self.breaks))


class DayEdit(Contract):
    user_id: Identifier
    expected_version: int = Field(ge=1)
    target_stops: int | None = Field(None,ge=1,le=30)
    remove_place_ids: list[Identifier] = Field(default_factory=list, max_length=30)
    add_place_ids: list[Identifier] = Field(default_factory=list, max_length=30)
    replacement_query: str | None = Field(None, min_length=1, max_length=2000)
    replacement_count: int | None = Field(None,ge=1,le=10)
    window: TimeWindow | None = None
    allow_optional_removal: bool = False
    ordered_place_ids: list[Identifier] | None = Field(None,max_length=30)
    duration_focus: list[Text] | None = Field(None,max_length=10)

    @model_validator(mode="after")
    def distinct(self):
        if set(self.remove_place_ids) & set(self.add_place_ids):
            raise ValueError("Không thể vừa bỏ vừa thêm cùng một địa điểm")
        if self.ordered_place_ids is not None and (self.remove_place_ids or self.add_place_ids or self.replacement_query):raise ValueError('Reorder must be separate from add/remove')
        return self


class ExtractRequest(Contract):
    message: str = Field(min_length=1, max_length=4000)
    context: dict = Field(default_factory=dict)
    use_llm: bool = False


class ChatRequest(Contract):
    chat_mode: Literal['planner','search','recommendation'] = 'planner'
    action_id: Identifier | None = None
    action_values: dict = Field(default_factory=dict,max_length=5)
    request_id: Identifier | None = None
    user_id: Identifier
    message: str = Field(min_length=1, max_length=4000)
    conversation_id: Identifier | None = None
    trip_id: Identifier | None = None
    expected_version: int | None = Field(None, ge=1)
    context: dict = Field(default_factory=dict)
    use_llm: bool = False
    preview_only: bool = False
    draft_id: Identifier | None = None
    routing_provider: Literal['configured','osrm','ors','mapbox'] = 'configured'


class RouteMatrixRequest(Contract):
    locations: list[Coordinate] = Field(min_length=1, max_length=81)
    transport: Literal["driving", "walking", "cycling"] = "driving"
    allow_estimates: bool = True


class SnapshotActivity(Contract):
    place_id: Identifier
    start_time: str = Field(min_length=16, max_length=35)
    end_time: str = Field(min_length=16, max_length=35)
    notes: list[str] = Field(default_factory=list, max_length=20)


class SnapshotDay(Contract):
    day: int = Field(ge=1, le=14)
    date: date
    activities: list[SnapshotActivity] = Field(default_factory=list, max_length=30)


class PreviewImportRequest(Contract):
    user_id: Identifier
    city: Text
    start_date: date
    days: int = Field(ge=1, le=14)
    party_size: int = Field(1, ge=1, le=100)
    preferences: list[Text] | None = Field(None, max_length=30)
    transport: Literal["driving", "walking", "cycling"] = "driving"
    daily_window: TimeWindow = Field(default_factory=lambda: TimeWindow(start="09:00", end="18:00"))
    conversation_id: Identifier | None = None
    routing_provider: Literal['configured','osrm','ors','mapbox'] = 'configured'
    day_plans: list[SnapshotDay] = Field(default_factory=list, max_length=14)


class Activity(Contract):
    place_id: str
    name: str
    place_type: str
    latitude: float
    longitude: float
    start_time: str
    end_time: str
    duration_minutes: int
    duration_source: str | None = None
    meal_slot: str | None = None
    time_intent: str | None = None
    estimated_sunset_time: str | None = None
    departure_time: str
    arrival_time: str
    travel_time_from_previous: int
    distance_from_previous_km: float
    waiting_minutes: int
    recommendation_score: float
    opening_hours_checked: bool
    opening_hours_source: str
    notes: list[str]
    order: int | None = None
    travel_from_previous_seconds: float | None = None
    distance_from_previous_meters: float | None = None


class RoutingSummary(Contract):
    source: str
    estimated: bool
    transport: str


class ReturnLeg(Contract):
    departure_time: str
    arrival_time: str
    duration_minutes: int
    distance_km: float


class TripDay(Contract):
    day: int
    date: str
    window: TimeWindow
    activities: list[Activity]
    return_leg: ReturnLeg | None
    total_distance_km: float
    total_travel_minutes: int
    end_time: str
    validation: dict[str, bool]
    routing: RoutingSummary | None = None
    total_visit_minutes: int = 0
    total_activity_minutes: int = 0
    total_elapsed_minutes: int | None = None
    remaining_window_minutes: int | None = None
    completion_reason: str | None = None
    total_distance_meters: float = 0
    total_travel_seconds: float = 0
    total_break_minutes: int = 0
    meal_pause_minutes: int = 0
    fillable_tail_minutes: int = 0


class TripResponse(Contract):
    trip_id: str
    version: int
    user_id: str
    city: str
    start_date: str
    timezone: str
    party_size: int
    days: list[TripDay]
    routing: RoutingSummary
    optimizer: str
    status: str
    unscheduled_required_place_ids: list[str]
    warnings: list[str]
    budget_optimized: bool
    summary: str
    last_edit: dict | None = None
