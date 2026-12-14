'use strict';

function selectPublishedChart(records, date, search, isBlocked) {
  const query = search.trim().toLowerCase();
  const weekday = date ? new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(date + 'T00:00:00Z')) : '';
  const matches = row => !query || [row.empId, row.name]
    .some(value => String(value ?? '').toLowerCase().includes(query));
  const duties = records.duties.filter(row =>
    row.date === date && ['ChartApproved', 'Approved'].includes(row.status) && matches(row)
  );
  const seen = new Set();
  const offdays = records.offdays.filter(row => {
    const key = String(row.empId).toLowerCase();
    if (row.status !== 'Approved' || row.englishDay !== weekday ||
      isBlocked(row.empId) || !matches(row) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const leaves = records.leaves.filter(row =>
    row.status === 'Approved' && date >= row.from && date <= row.to &&
    !isBlocked(row.empId) && matches(row)
  );
  return { duties, offdays, leaves, weekday };
}
