/** Calendar days as "2027-01-20", in the device's own day. */
const two = (n: number) => String(n).padStart(2, "0");

export const dayOf = (d: Date | string) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}`;
};
export const today = () => dayOf(new Date());
/** Noon, so a clock change never moves the day. */
export const dayDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00`);
export const plusDays = (day: string, n: number) => {
  const d = dayDate(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
/** The same day n months on; the 31st becomes the last day of a shorter month. */
export const plusMonths = (day: string, n: number) => {
  const d = dayDate(day);
  const date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return dayOf(d);
};
