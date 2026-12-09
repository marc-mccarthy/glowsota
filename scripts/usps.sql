-- USPS abbreviations, so addresses and street names read the way people type them ("232nd Ave NW").
-- Included by load-addresses.sql and load-streets.sql inside their transaction.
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
