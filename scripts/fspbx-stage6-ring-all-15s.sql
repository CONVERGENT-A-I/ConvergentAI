-- FusionPBX / FSPBX: Stage 6 Phase 1 queue settings for all Community MTG MLO state queues.
--
-- Source: "Ailana Stage 6 Human Transfer, Wait-Time Engagement Library.md" → Dev requirements:
--   * ring-all: every available loan officer in the state queue rings at once, first to answer wins
--   * one round only, 15-second limit, no retry, no overflow
--   * no voicemail / forward-on-no-answer for queue calls
-- Plus: no queue greeting and silent hold music, because Ailana speaks to the customer during
-- the wait and anything the queue plays would be heard underneath her.
--
-- Supersedes scripts/fspbx-update-queue-wait-60s.sql (60 s wait). Do not run both.
--
-- NOT YET RUN AGAINST ANY DATABASE. Before running:
--   1. Take a backup of v_call_center_queues and v_call_center_agents.
--   2. Run the PREVIEW block alone and check the column names exist in your FSPBX version
--      (they match stock FusionPBX; FSPBX keeps the same tables).
--   3. Test on ONE queue first (replace the LIKE with queue_extension = '70xx'), place a test
--      transfer, and confirm in the agent logs: "[stage6]: outcome=connected" or "outcome=callback".
--
-- The Ailana backend already runs `callcenter_config queue reload <queue>` before every
-- availability check, so mod_callcenter picks the new settings up on the next transfer.
-- Rollback: restore the backup, or re-run with your previous values.

-- ── PREVIEW (read only) ────────────────────────────────────────────────────────────────────
SELECT queue_name,
       queue_extension,
       queue_strategy,
       queue_max_wait_time,
       queue_max_wait_time_with_no_agent,
       queue_max_wait_time_with_no_agent_time_reached,
       queue_timeout_action,
       queue_moh_sound,
       queue_greeting
  FROM v_call_center_queues
 WHERE queue_name LIKE 'communitymtg_mlo_%'
 ORDER BY queue_extension;

SELECT a.agent_name, a.agent_id, a.agent_call_timeout, a.agent_contact
  FROM v_call_center_agents a
 WHERE EXISTS (SELECT 1
                 FROM v_call_center_tiers t
                 JOIN v_call_center_queues q ON q.call_center_queue_uuid = t.call_center_queue_uuid
                WHERE t.call_center_agent_uuid = a.call_center_agent_uuid
                  AND q.queue_name LIKE 'communitymtg_mlo_%')
 ORDER BY a.agent_name;

-- ── APPLY ──────────────────────────────────────────────────────────────────────────────────
BEGIN;

-- Safety guard: this release expects exactly 51 state queues.
DO $$
DECLARE
  queue_count integer;
BEGIN
  SELECT count(*) INTO queue_count
    FROM v_call_center_queues
   WHERE queue_name LIKE 'communitymtg_mlo_%';
  IF queue_count <> 51 THEN
    RAISE EXCEPTION 'Expected 51 communitymtg_mlo queues, found %. No rows were updated.', queue_count;
  END IF;
END $$;

UPDATE v_call_center_queues
   SET queue_strategy = 'ring-all',
       -- 15 s from the customer entering the queue to a loan officer answering. This also caps the
       -- no-agent case (the with_no_agent columns are left as they are: in mod_callcenter 0 means
       -- "no limit", and Ailana's availability pre-check skips ringing when nobody is free).
       queue_max_wait_time = '15',
       -- On timeout, no voicemail or other destination: the SIP leg ends and Ailana offers the
       -- callback (6-S6). Check in a test call that an empty action hangs up on your FSPBX version.
       queue_timeout_action = NULL,
       -- Ailana speaks during the wait: no hold music, no greeting.
       queue_moh_sound = 'silence_stream://-1',
       queue_greeting = NULL
 WHERE queue_name LIKE 'communitymtg_mlo_%';

-- Each loan officer's phone rings for at most 15 s per offer.
UPDATE v_call_center_agents a
   SET agent_call_timeout = '15'
 WHERE EXISTS (SELECT 1
                 FROM v_call_center_tiers t
                 JOIN v_call_center_queues q ON q.call_center_queue_uuid = t.call_center_queue_uuid
                WHERE t.call_center_agent_uuid = a.call_center_agent_uuid
                  AND q.queue_name LIKE 'communitymtg_mlo_%');

-- Verify before committing.
SELECT queue_name, queue_extension, queue_strategy, queue_max_wait_time,
       queue_timeout_action, queue_moh_sound, queue_greeting
  FROM v_call_center_queues
 WHERE queue_name LIKE 'communitymtg_mlo_%'
 ORDER BY queue_extension;

COMMIT;

-- ── OPTIONAL, NOT APPLIED ABOVE: deliberate "Accept" key ─────────────────────────────────────
-- The Stage 6 doc requires a deliberate accept action, so a phone's own voicemail or call
-- forwarding can never count as the loan officer answering. FreeSWITCH supports this with
-- group_confirm_key on the agent's contact string, e.g.:
--
--   {group_confirm_key=1,group_confirm_file=<your "press 1 to accept" prompt>,call_timeout=15}user/1001@<domain>
--
-- This changes every officer's contact string and needs a recorded prompt, so it is left for a
-- manual, one-agent-at-a-time change after testing. Also turn off "forward on no answer" and
-- voicemail on each loan officer's extension in the FSPBX UI.
