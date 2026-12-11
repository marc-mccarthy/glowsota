-- Clients insert comments and stars only through these columns, so created_at and status are always the server's:
-- a backdated comment skipped the 30-an-hour limit, and a future-dated star lifted trending.
revoke insert on comments, likes from anon, authenticated;
grant insert (display_id, user_id, body, reply_to) on comments to authenticated;
grant insert (display_id, user_id) on likes to authenticated;
