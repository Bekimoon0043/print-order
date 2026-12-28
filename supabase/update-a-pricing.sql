-- One-time update for an existing app_config row. Run after supabase/schema.sql.
update public.app_config
set
  value = jsonb_set(
    value,
    '{papers}',
    (
      select jsonb_agg(
        case
          when paper.item->>'id' = 'a2-plot' then
            jsonb_set(jsonb_set(paper.item, '{bw}', '200'), '{color}', '200')
          when paper.item->>'id' = 'a1-plot' then
            jsonb_set(jsonb_set(paper.item, '{bw}', '400'), '{color}', '400')
          when paper.item->>'id' = 'a2-blue' then
            jsonb_set(paper.item, '{bw}', '200')
          when paper.item->>'id' = 'a1-blue' then
            jsonb_set(paper.item, '{bw}', '400')
          else paper.item
        end
        order by paper.position
      )
      from jsonb_array_elements(value->'papers') with ordinality as paper(item, position)
    ),
    false
  ),
  updated_at = now()
where key = 'pricing';
