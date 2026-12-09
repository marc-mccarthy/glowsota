-- Turns the staged MetroGIS rows in address_import.raw into address_points, then drops the stage.
\set ON_ERROR_STOP 1
set search_path = public, extensions;
begin;

-- USPS abbreviations, so addresses read the way people type them ("232nd Ave NW").
create temp table usps (word text primary key, short text not null) on commit drop;
insert into usps values
  ('North', 'N'), ('South', 'S'), ('East', 'E'), ('West', 'W'),
  ('Northeast', 'NE'), ('Northwest', 'NW'), ('Southeast', 'SE'), ('Southwest', 'SW'),
  ('Alley', 'Aly'), ('Avenue', 'Ave'), ('Bend', 'Bnd'), ('Bluff', 'Blf'), ('Boulevard', 'Blvd'),
  ('Causeway', 'Cswy'), ('Center', 'Ctr'), ('Circle', 'Cir'), ('Court', 'Ct'), ('Cove', 'Cv'),
  ('Creek', 'Crk'), ('Crescent', 'Cres'), ('Crest', 'Crst'), ('Crossing', 'Xing'), ('Curve', 'Curv'),
  ('Drive', 'Dr'), ('Estates', 'Ests'), ('Extension', 'Ext'), ('Freeway', 'Fwy'), ('Glen', 'Gln'),
  ('Green', 'Grn'), ('Grove', 'Grv'), ('Heights', 'Hts'), ('Highway', 'Hwy'), ('Hill', 'Hl'),
  ('Hills', 'Hls'), ('Hollow', 'Holw'), ('Junction', 'Jct'), ('Knoll', 'Knl'), ('Landing', 'Lndg'),
  ('Lane', 'Ln'), ('Manor', 'Mnr'), ('Parkway', 'Pkwy'), ('Place', 'Pl'), ('Plaza', 'Plz'),
  ('Point', 'Pt'), ('Ridge', 'Rdg'), ('Road', 'Rd'), ('Square', 'Sq'), ('Street', 'St'),
  ('Terrace', 'Ter'), ('Trail', 'Trl'), ('View', 'Vw'), ('Village', 'Vlg');

truncate address_points;

insert into address_points (id, full_address, city, zip, geom)
select distinct on (a.full_address, a.zip) a.objectid, a.full_address, a.city, a.zip, a.geom
from (
  select r.objectid,
         concat_ws(' ',
           concat(r.anumberpre, r.anumber, case
             when r.anumbersuf ~ '^[A-Za-z][0-9]?$' then r.anumbersuf
             when r.anumbersuf !~* '^unit ' then ' ' || r.anumbersuf
           end),
           r.st_pre_mod, coalesce(pd.short, r.st_pre_dir), r.st_pre_typ, r.st_pre_sep, r.st_name,
           coalesce(pt.short, r.st_pos_typ), coalesce(sd.short, r.st_pos_dir), r.st_pos_mod) as full_address,
         coalesce(r.postcomm, r.ctu_name) as city,
         r.zip,
         r.geom::geography as geom
  from address_import.raw r
  left join usps pd on pd.word = r.st_pre_dir
  left join usps pt on pt.word = r.st_pos_typ
  left join usps sd on sd.word = r.st_pos_dir
  where r.anumber is not null and r.st_name is not null and r.geom is not null
) a
order by a.full_address, a.zip, a.objectid;

drop schema address_import cascade;
commit;

analyze address_points;
select count(*) as address_points_loaded from address_points;
