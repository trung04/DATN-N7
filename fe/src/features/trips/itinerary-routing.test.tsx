import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ItineraryTray } from './itinerary-tray'
import { useTripDraftStore } from '@/stores/trip-draft'
import type { Itinerary, PlannerResult, RoutingDaySummary, Stopover } from '@/types/domain'

const trip: Itinerary={id:'draft',userId:'u',name:'Đà Nẵng',city:'Đà Nẵng',startDate:'2099-12-15',endDate:'2099-12-16',adults:2,children:0,budget:0,note:'',source:'demo-planner',status:'DRAFT'}
const stops: Stopover[]=[0,1].map(i=>({id:`s${i}`,tripId:'draft',placeId:`p${i}`,name:`Điểm ${i+1}`,address:'Đà Nẵng',start:`2099-12-15T${i?'11':'09'}:00`,end:`2099-12-15T${i?'12':'10'}:00`,order:i+1,note:'',distanceKmFromPrevious:i?3.8:0,travelMinutesFromPrevious:i?12:0}))
const routingDays: RoutingDaySummary[]=[{date:'2099-12-15',totalDistanceKm:5.3,totalTravelMinutes:17,returnLeg:{distanceKm:1.5,travelMinutes:5}},
  {date:'2099-12-16',totalDistanceKm:0,totalTravelMinutes:0}]
function tray(activeDay='2099-12-15',current=true,metrics=true) {
  return <MemoryRouter><ItineraryTray trip={trip} stops={metrics?stops:stops.map(stop=>({...stop,distanceKmFromPrevious:null,travelMinutesFromPrevious:null}))} activities={[]}
    days={['2099-12-15','2099-12-16']} activeDay={activeDay} stopForm={null} activityForm={null}
    routingDays={metrics?routingDays:[]} routingCurrent={current}
    onChangeDay={vi.fn()} onAddStop={vi.fn()} onEditStop={vi.fn()} onChangeStop={vi.fn()} onSaveStop={vi.fn()} onCancelStop={vi.fn()}
    onAddActivity={vi.fn()} onEditActivity={vi.fn()} onChangeActivity={vi.fn()} onSaveActivity={vi.fn()} onCancelActivity={vi.fn()} onLocateStop={vi.fn()} onDelete={vi.fn()} /></MemoryRouter>
}
afterEach(()=>{cleanup();useTripDraftStore.getState().clearDraft()})
describe('Itinerary road metrics',()=>{
  it('shows day totals, each incoming leg and the return leg without a fake first leg',()=>{
    render(tray())
    expect(screen.getByLabelText('Tổng di chuyển trong ngày')).toHaveTextContent('5,3 km · 17 phút')
    expect(screen.getByLabelText('Di chuyển đến Điểm 2')).toHaveTextContent('3,8 km · 12 phút')
    expect(screen.queryByLabelText('Di chuyển đến Điểm 1')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Di chuyển đến điểm kết thúc')).toHaveTextContent('1,5 km · 5 phút')
  })
  it('switches day totals and preserves a real zero value',()=>{
    const view=render(tray())
    view.rerender(tray('2099-12-16'))
    expect(screen.getByLabelText('Tổng di chuyển trong ngày')).toHaveTextContent('0 km · 0 phút')
    expect(screen.queryByLabelText('Di chuyển đến Điểm 2')).not.toBeInTheDocument()
  })
  it('hides missing and stale routing rather than inventing values',()=>{
    const view=render(tray('2099-12-15',true,false))
    expect(screen.queryByLabelText('Tổng di chuyển trong ngày')).not.toBeInTheDocument()
    view.rerender(tray('2099-12-15',false))
    expect(screen.queryByLabelText('Tổng di chuyển trong ngày')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Di chuyển đến Điểm 2')).not.toBeInTheDocument()
    expect(screen.getByText(/cần tính lại quãng đường/)).toBeInTheDocument()
  })
  it('retains metrics in draft state and clears them when a new preview omits them',()=>{
    const preview: PlannerResult={trip,stops,activities:[],totalCost:null,explanation:'Lịch',routingDays,totalDistanceKm:5.3}
    const state=useTripDraftStore.getState()
    state.initFromAiPreview('u',preview,{assistantMessage:'Lịch'})
    expect(useTripDraftStore.getState().routingDays).toEqual(routingDays)
    expect(useTripDraftStore.getState().stops[1]?.travelMinutesFromPrevious).toBe(12)
    useTripDraftStore.getState().applyAiPreview({...preview,routingDays:undefined,totalDistanceKm:undefined})
    expect(useTripDraftStore.getState().routingDays).toEqual([])
    expect(useTripDraftStore.getState().totalDistanceKm).toBeNull()
  })
})
