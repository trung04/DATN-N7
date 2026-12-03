class Conflict(ValueError):
    pass

class NotFound(ValueError):
    pass

class PlanningInfeasible(ValueError):
    """Valid input whose mandatory visits cannot be scheduled; never a malformed date."""
    pass

class EditInfeasible(PlanningInfeasible,Conflict):
    """Keep HTTP 409 edit compatibility, but distinguish infeasibility from stale versions."""
    pass

def install_exception_handlers(application):
    from fastapi.responses import JSONResponse
    async def not_found(request, exc):
        return JSONResponse(status_code=404, content={"detail":str(exc)})
    async def conflict(request, exc):
        return JSONResponse(status_code=409, content={"detail":str(exc)})
    async def value_error(request, exc):
        return JSONResponse(status_code=422, content={"detail":str(exc)})
    application.add_exception_handler(NotFound,not_found)
    application.add_exception_handler(Conflict,conflict)
    application.add_exception_handler(ValueError,value_error)
