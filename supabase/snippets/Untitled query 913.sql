select
  e.title,
  o.label,
  e.status,
  to_char(e.starts_at at time zone 'America/Detroit', 'Dy Mon DD, HH12:MI AM') as starts,
  e.location,
  string_agg(h.display_name, ', ') as hosts
from events e
join organizations o on o.id = e.organization_id
left join event_hosts h on h.event_id = e.id
group by e.id, o.label
order by e.starts_at;