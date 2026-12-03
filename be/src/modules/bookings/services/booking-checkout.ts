export function hasReachedCheckout(
  checkOutDate: string,
  checkOutTime: string,
  now = Date.now(),
): boolean {
  // Hotel checkout times are defined in Vietnam local time.
  return Date.parse(`${checkOutDate}T${checkOutTime}+07:00`) <= now;
}
