-- Turns the staged MetroGIS rows in street_import.raw into street_segments, then drops the stage.
\set ON_ERROR_STOP 1
set search_path = public, extensions;
begin;

\ir usps.sql

update displays set street_segment_id = null where street_segment_id is not null;
delete from street_segments;

-- Nameless pieces are ramps and driveways, not streets anyone drives down for lights.
insert into street_segments (id, name, city, geom)
select r.objectid,
       concat_ws(' ', r.st_pre_mod, coalesce(pd.short, r.st_pre_dir), r.st_pre_typ, r.st_pre_sep, r.st_name,
                 coalesce(pt.short, r.st_pos_typ), coalesce(sd.short, r.st_pos_dir), r.st_pos_mod),
       coalesce(r.ctu_name_l, r.ctu_name_r),
       r.geom
from street_import.raw r
left join usps pd on pd.word = r.st_pre_dir
left join usps pt on pt.word = r.st_pos_typ
left join usps sd on sd.word = r.st_pos_dir
where r.st_name is not null and r.geom is not null;

drop schema street_import cascade;
select snap_displays_to_streets() as displays_on_streets;
commit;

analyze street_segments;
select refresh_hot_streets();
select count(*) as street_segments_loaded from street_segments;
