-- Durable background jobs (Supabase Queues / pgmq). Safe to re-run: the extension is already
-- enabled on Supabase and pgmq.create is a no-op for an existing queue.
CREATE EXTENSION IF NOT EXISTS pgmq;

SELECT pgmq.create('email_notifications');
SELECT pgmq.create('file_processing');

-- The API and worker connect as the database owner through Prisma, which bypasses RLS.
-- Enabling it keeps the queue tables closed to the Supabase anon/authenticated API roles.
ALTER TABLE pgmq."q_email_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgmq."a_email_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgmq."q_file_processing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgmq."a_file_processing" ENABLE ROW LEVEL SECURITY;
