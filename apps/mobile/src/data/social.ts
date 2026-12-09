import {
  readCommentCount,
  readLikers,
  readRecentComments,
  type CommentInboxRow,
  type CommentRow,
  type FeedCursor,
  type FeedItem,
  type FollowRow,
  type FollowStatus,
  type InvitePreview,
  type KudosInboxRow,
  type KudosState,
  type Liker,
  type RecentComment,
  type ReportReason,
} from '@liftcamp/shared';

import type { ExerciseInfo } from '@/data/workouts';

import { supabase } from '../../lib/supabase';

/**
 * Calls for follows, invites and blocks (docs/social-spec.md). Every one is
 * a SECURITY DEFINER function in supabase/migrations/20261004120000_social_schema.sql
 * or docs/social-safety.sql. The one table touched directly is the
 * caller's own user_profiles row, for community_rules_accepted_at. Screens
 * never import `supabase`.
 *
 * Online only. Nothing here goes through the write queue: a follow needs
 * the other person's answer, so there is nothing useful to do offline.
 * Never throws: every call answers a SocialResult, so a read at launch or
 * on Home focus cannot leave an unhandled rejection.
 *
 * A refusal comes back as the server's own message ("Use their invite link
 * to follow them."), which is written to be shown as it is. A request that
 * never reached the server gets a generic line.
 */

export type SocialResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string };

const OFFLINE = 'Could not reach LiftCamp. Check your connection and try again.';

async function call<T>(run: () => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>): Promise<SocialResult<T>> {
  try {
    const { data, error } = await run();
    if (error) {
      // Raised by the functions with a sentence for the user. Anything
      // else (a network or gateway failure) gets the generic line.
      const known = error.code === '42501' || error.code === 'P0002' || error.code === '22023';
      return { ok: false, message: known && error.message ? error.message : OFFLINE, code: error.code };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}

/** Social on for the caller, asked now rather than from the launch latch. */
export function socialAccessNow(): Promise<SocialResult<boolean>> {
  return call(() => supabase.rpc('social_access'));
}

/** The caller's invite code, made on first use. */
export function myInviteCode(): Promise<SocialResult<string>> {
  return call(() => supabase.rpc('my_invite_code'));
}

/** A new code; the old link stops working. */
export function regenerateInviteCode(): Promise<SocialResult<string>> {
  return call(() => supabase.rpc('regenerate_invite_code'));
}

/** The inviter behind a code, or no row when the code does not work for the caller. */
export function invitePreview(code: string): Promise<SocialResult<InvitePreview[]>> {
  return call(() => supabase.rpc('invite_preview', { p_code: code }));
}

/**
 * From an invite: 'follow' asks to follow the inviter, 'let_follow' offers
 * to let them follow the caller. Answers the row's status; 'accepted' when
 * it met a request the inviter had already sent.
 */
export function requestFollow(code: string, direction: 'follow' | 'let_follow'): Promise<SocialResult<FollowStatus>> {
  return call(() => supabase.rpc('request_follow', { p_code: code, p_direction: direction }));
}

/** Follow back: only toward someone already connected by a follow row. */
export function requestFollowUser(userId: string): Promise<SocialResult<FollowStatus>> {
  return call(() => supabase.rpc('request_follow_user', { p_user: userId }));
}

/** Approve or decline a request waiting on the caller. Decline is silent. */
export function respondFollow(row: Pick<FollowRow, 'follower_id' | 'followee_id'>, accept: boolean): Promise<SocialResult<FollowStatus>> {
  return call(() =>
    supabase.rpc('respond_follow', { p_follower: row.follower_id, p_followee: row.followee_id, p_accept: accept }),
  );
}

/** Withdraw a request, unfollow, or remove a follower. Silent either way. */
export function endFollow(row: Pick<FollowRow, 'follower_id' | 'followee_id'>): Promise<SocialResult<null>> {
  return call(() => supabase.rpc('end_follow', { p_follower: row.follower_id, p_followee: row.followee_id }));
}

/** Every follow row the caller is in, with the other person's username. */
export function listFollows(): Promise<SocialResult<FollowRow[]>> {
  return call(() => supabase.rpc('list_follows'));
}

/** Removes follows both ways and stops new requests between the two. */
export function blockUser(userId: string): Promise<SocialResult<null>> {
  return call(() => supabase.rpc('block_user', { p_user: userId }));
}

export function unblockUser(userId: string): Promise<SocialResult<null>> {
  return call(() => supabase.rpc('unblock_user', { p_user: userId }));
}

export type BlockedUser = { user_id: string; username: string | null; created_at: string };

export function listBlocks(): Promise<SocialResult<BlockedUser[]>> {
  return call(() => supabase.rpc('list_blocks'));
}

// ---------------------------------------------------------------------------
// Feed, people and kudos (social-feed)
// ---------------------------------------------------------------------------

/**
 * Finished workouts newest first: the following feed (last 14 days) with no
 * `user`, or one person's workouts, any age, with `user`. Pages on the last
 * item's finished_at and id.
 */
export async function socialFeed(opts: {
  cursor: FeedCursor | null;
  limit: number;
  user?: string;
}): Promise<SocialResult<FeedItem[]>> {
  const result = await call<FeedItem[] | null>(() =>
    supabase.rpc('social_feed', {
      p_before: opts.cursor?.before,
      p_before_id: opts.cursor?.beforeId,
      p_limit: opts.limit,
      p_user: opts.user,
    }),
  );
  if (!result.ok) return result;
  // The cards draw from these fields; a row without them never reaches one.
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .filter((r) => r && typeof r.workout_id === 'string' && typeof r.user_id === 'string')
      .map((r) => ({
        ...r,
        exercises: Array.isArray(r.exercises) ? r.exercises : [],
        volume: r.volume == null ? null : Number(r.volume),
        kudos_count: Number(r.kudos_count) || 0,
        kudos_given: r.kudos_given === true,
        can_interact: r.can_interact !== false,
        comment_count: readCommentCount(r),
        recent_comments: readRecentComments(r),
        likers: readLikers(r),
        completed_sets: Number(r.completed_sets) || 0,
      })),
  };
}

export type FriendWorkoutSet = {
  id: string;
  position: number;
  weight: string | null;
  weight_value: number | null;
  weight_unit: string;
  reps: number | null;
  completed: boolean;
  /** 'warmup' for a warm-up row (docs/pro-warmup-social-counts.sql), badged W. */
  set_type?: string | null;
  /** Cardio only, from docs/social-safety.sql. Missing before it runs. */
  duration_seconds?: number | null;
  distance_meters?: number | null;
  incline_percent?: number | null;
};

export type FriendWorkoutExercise = {
  id: string;
  position: number;
  /** Null when the owner's phone did not know. */
  pr: boolean | null;
  /** ExerciseInfo plus `is_custom` (docs/social-safety.sql): their own exercise, which Copy skips. */
  exercise: ExerciseInfo & { is_custom?: boolean | null };
  sets: FriendWorkoutSet[];
};

/** social_workout(): another person's finished workout, or null when the caller cannot see it. */
export type FriendWorkout = {
  id: string;
  user_id: string;
  username: string | null;
  name: string | null;
  note: string | null;
  workout_date: string;
  created_at: string;
  finished_at: string;
  volume: number | null;
  volume_unit: string | null;
  pr_count: number | null;
  completed_sets: number;
  kudos_count: number;
  kudos_given: boolean;
  /** A mutual follow; likes need one. Missing before docs/social-safety.sql, read as true. */
  can_interact: boolean;
  /** Comments the viewer can see, 0 without a mutual follow (docs/social-comments.sql). */
  comment_count: number;
  /** The latest 2 comments, oldest first; [] without a mutual follow (docs/social-feed-inline.sql). */
  recent_comments: RecentComment[];
  /** Up to 3 kudos givers, newest first, never the viewer; [] without a mutual follow. */
  likers: Liker[];
  exercises: FriendWorkoutExercise[];
};

export async function socialWorkout(workoutId: string): Promise<SocialResult<FriendWorkout | null>> {
  const result = await call<FriendWorkout | null>(() => supabase.rpc('social_workout', { p_workout: workoutId }));
  if (!result.ok || !result.data || typeof result.data !== 'object') return result.ok ? { ok: true, data: null } : result;
  const w = result.data;
  return {
    ok: true,
    data: {
      ...w,
      exercises: (Array.isArray(w.exercises) ? w.exercises : []).map((we) => ({
        ...we,
        sets: Array.isArray(we.sets) ? we.sets : [],
      })),
      volume: w.volume == null ? null : Number(w.volume),
      kudos_count: Number(w.kudos_count) || 0,
      kudos_given: w.kudos_given === true,
      can_interact: w.can_interact !== false,
      comment_count: readCommentCount(w),
      recent_comments: readRecentComments(w),
      likers: readLikers(w),
      completed_sets: Number(w.completed_sets) || 0,
    },
  };
}

/** social_profile(): one row while the two are connected by a follow either way, none otherwise. */
export type SocialProfile = {
  user_id: string;
  username: string | null;
  i_follow: FollowStatus | null;
  follows_me: FollowStatus | null;
  /** An accepted follow from me with no block: their workouts are visible. */
  can_view: boolean;
};

export function socialProfile(userId: string): Promise<SocialResult<SocialProfile[]>> {
  return call(() => supabase.rpc('social_profile', { p_user: userId }));
}

/** social_streak(): their weekly target and finished workout dates. No row when not visible. */
export type SocialStreak = { weekly_target: number; dates: string[] };

export function socialStreak(userId: string): Promise<SocialResult<SocialStreak[]>> {
  return call(() => supabase.rpc('social_streak', { p_user: userId }));
}

/**
 * Gives kudos (`given` true) or takes them back (false). Sends the state
 * the user wants, so a repeat or a stale screen cannot flip it the wrong
 * way. Answers the state after.
 */
export async function setKudosOn(workoutId: string, given: boolean): Promise<SocialResult<KudosState>> {
  const result = await call<{ given: boolean; kudos_count: number }[]>(() =>
    supabase.rpc('set_kudos', { p_workout: workoutId, p_given: given }),
  );
  if (!result.ok) return result;
  const row = result.data?.[0];
  return row ? { ok: true, data: { given: row.given, count: row.kudos_count } } : { ok: false, message: OFFLINE };
}

export type KudosGiver = { user_id: string; username: string | null; created_at: string };

/** Who gave kudos on one of the caller's own workouts, newest first. */
export function workoutKudos(workoutId: string): Promise<SocialResult<KudosGiver[]>> {
  return call(() => supabase.rpc('workout_kudos', { p_workout: workoutId }));
}

/** Kudos others gave on the caller's workouts in the last 30 days, for the inbox. */
export function kudosInbox(): Promise<SocialResult<KudosInboxRow[]>> {
  return call(() => supabase.rpc('social_kudos_inbox', {}));
}

// ---------------------------------------------------------------------------
// Safety: reports, the text check and the community rules
// (docs/social-v1-spec.md, Branch 2: social-safety)
// ---------------------------------------------------------------------------

/**
 * Reports someone the caller is connected to, with the workout when the
 * report came from one. The 10-a-day limit comes back with code 54000;
 * `reportErrorMessage` in shared turns that into the app's line.
 */
export function fileReport(input: {
  userId: string;
  workoutId: string | null;
  reason: ReportReason;
}): Promise<SocialResult<string>> {
  return call(() =>
    supabase.rpc('file_report', {
      p_target_user: input.userId,
      // Generated as string; the function takes null for "no workout".
      p_target_workout: input.workoutId as string,
      p_reason: input.reason,
    }),
  );
}

/**
 * Whether `text` passes the blocklist (`text_allowed`, docs/social-safety.sql
 * Section 1). Null when the server did not answer, so a caller can tell
 * "blocked" from "could not ask".
 */
export async function textAllowed(text: string): Promise<boolean | null> {
  const result = await call<boolean>(() => supabase.rpc('text_allowed', { p_text: text }));
  return result.ok && typeof result.data === 'boolean' ? result.data : null;
}

/**
 * The account's community_rules_accepted_at, read from its own profile row
 * (owner RLS). Null for never accepted; an error when the read failed.
 */
export async function communityRulesAcceptedAt(userId: string): Promise<SocialResult<string | null>> {
  const result = await call<{ community_rules_accepted_at: string | null } | null>(() =>
    supabase.from('user_profiles').select('community_rules_accepted_at').eq('user_id', userId).maybeSingle(),
  );
  if (!result.ok) return result;
  return { ok: true, data: result.data?.community_rules_accepted_at ?? null };
}

/** Records the agreement on the account's profile row (owner RLS allows it). */
export async function acceptCommunityRules(userId: string, at: string): Promise<SocialResult<null>> {
  return call(() =>
    supabase.from('user_profiles').update({ community_rules_accepted_at: at }).eq('user_id', userId),
  );
}

/**
 * The profile photos the caller may see among `ids`, keyed by user id
 * (docs/profile-photos-spec.md). An id missing from the map shows
 * initials. Null when the call failed. Screens go through `useAvatars` in
 * lib/avatars.ts, which caches and batches; this is its one call.
 */
export async function getAvatars(ids: string[]): Promise<Map<string, string> | null> {
  if (ids.length === 0) return new Map();
  const result = await call<{ user_id: string; avatar_url: string }[]>(() =>
    supabase.rpc('social_avatars', { p_ids: ids }),
  );
  if (!result.ok) return null;
  return new Map((result.data ?? []).map((r) => [r.user_id, r.avatar_url]));
}

/**
 * The account's "Show my Google photo" switch, read from its own profile
 * row (owner RLS): true when the photo is hidden. An error when the read
 * failed.
 */
export async function avatarHidden(userId: string): Promise<SocialResult<boolean>> {
  const result = await call<{ avatar_hidden: boolean } | null>(() =>
    supabase.from('user_profiles').select('avatar_hidden').eq('user_id', userId).maybeSingle(),
  );
  if (!result.ok) return result;
  return { ok: true, data: result.data?.avatar_hidden ?? false };
}

/**
 * Hides or shows the account's Google photo to friends. Owner RLS allows
 * the write; a trigger keeps the photo and its check status out of the
 * app's reach. No row changed counts as a failure.
 */
export async function setAvatarHidden(userId: string, hidden: boolean): Promise<SocialResult<null>> {
  const result = await call<{ user_id: string }[] | null>(() =>
    supabase.from('user_profiles').update({ avatar_hidden: hidden }).eq('user_id', userId).select('user_id'),
  );
  if (!result.ok) return result;
  if (!result.data || result.data.length === 0) return { ok: false, message: OFFLINE };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Comments (docs/social-v2-spec.md, Branch 3: social-comments). Every call
// is a SECURITY DEFINER function in docs/social-comments.sql; the table has
// no client grants. Online only, like the rest of this file.
// ---------------------------------------------------------------------------

/**
 * Adds a comment and answers its id. The blocklist (23514) and the
 * 30-an-hour limit (54000) come back with their codes, for
 * `commentErrorMessage` in shared.
 */
export function addComment(workoutId: string, body: string): Promise<SocialResult<string>> {
  return call(() => supabase.rpc('add_comment', { p_workout: workoutId, p_body: body }));
}

/** Deletes a comment the caller wrote, or any on their own workout. False when nothing matched. */
export function deleteComment(commentId: string): Promise<SocialResult<boolean>> {
  return call(() => supabase.rpc('delete_comment', { p_comment: commentId }));
}

/**
 * A workout's comments, oldest first, up to 200. No rows when the caller
 * may not read them (no mutual follow), the same as none written.
 */
export async function workoutComments(workoutId: string): Promise<SocialResult<CommentRow[]>> {
  const result = await call<CommentRow[] | null>(() => supabase.rpc('workout_comments', { p_workout: workoutId }));
  if (!result.ok) return result;
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .filter((r) => r && typeof r.id === 'string' && typeof r.body === 'string')
      .map((r) => ({ ...r, mine: r.mine === true, can_delete: r.can_delete === true })),
  };
}

/** Comments others left on the caller's workouts in the last 30 days, for the inbox. */
export function commentInbox(): Promise<SocialResult<CommentInboxRow[]>> {
  return call(() => supabase.rpc('social_comment_inbox', {}));
}

/** Reports a comment. Shares file_report's 10-a-day limit (54000). */
export function fileCommentReport(commentId: string, reason: ReportReason): Promise<SocialResult<string>> {
  return call(() => supabase.rpc('file_comment_report', { p_comment: commentId, p_reason: reason }));
}
