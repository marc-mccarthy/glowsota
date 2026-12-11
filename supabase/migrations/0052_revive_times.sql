-- 0038's post_display, same arguments: a poster or owner bringing back their own dropped listing sets the times
-- they picked (empty keeps the old ones); someone else's revival still never changes them.
create or replace function post_display(p_title text, p_description text, p_lng double precision, p_lat double precision, p_address text, p_city text, p_zip text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_hours text DEFAULT NULL::text, p_season season DEFAULT 'christmas'::season, p_address_source text DEFAULT 'pin'::text, p_self boolean DEFAULT false, p_lights_on time DEFAULT NULL, p_lights_off time DEFAULT NULL)
 RETURNS TABLE(id uuid, slug text, status display_status)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v record;
begin
  if p_lights_on is not null and p_lights_on = p_lights_off then
    raise exception 'The lights cannot go off when they come on';
  end if;
  select c.id, c.slug, c.status into v
    from create_display(p_title, p_description, p_lng, p_lat, p_address, p_city, p_zip, p_tags, p_hours, p_season,
                        p_address_source, p_self) c;
  update displays d set lights_on = p_lights_on, lights_off = p_lights_off
   where d.id = v.id
     and (d.created_at = now()
          or (auth.uid() in (d.created_by, d.owner_id) and (p_lights_on is not null or p_lights_off is not null)));
  return query select v.id, v.slug, v.status;
end $function$;
