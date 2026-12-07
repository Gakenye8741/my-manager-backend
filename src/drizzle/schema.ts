// ============================================================================
// GNH COMMAND — DRIZZLE SCHEMA (v2, fixed)
// Dual auth: Clerk + custom JWT (rotating refresh tokens).
// Single-owner enforced at DB level via partial unique index on 'owner' role.
//
// CONVENTIONS
//  - Synced tables (mobile writes) carry updatedAt + deletedAt (soft delete).
//    The client generates the UUID `id`, so inserts must accept a supplied id.
//  - numeric() columns come back from Drizzle as STRINGS. Do money maths with a
//    decimal library (decimal.js / big.js) or in SQL, never with JS floats.
//  - Postgres does not auto-index FKs, so FK columns that are queried carry
//    an explicit index.
// ============================================================================

import {
  pgTable,
  pgEnum,
  uuid,
  integer,
  text,
  boolean,
  timestamp,
  date,
  time,
  real,
  numeric,
  jsonb,
  index,
  uniqueIndex,
  check,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// ============================================================================
// SHARED COLUMN HELPERS (functions, so every table gets its own builder)
// ============================================================================

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date());
const deletedAt = () => timestamp('deleted_at', { withTimezone: true });

// ============================================================================
// ENUMS
// ============================================================================

export const userRoleEnum = pgEnum('user_role', ['owner', 'member', 'admin']);
export const authProviderEnum = pgEnum('auth_provider', ['clerk', 'local']);
export const loginChallengeStatusEnum = pgEnum('login_challenge_status', [
  'pending', 'approved', 'denied', 'expired',
]);
export const pushPlatformEnum = pgEnum('push_platform', ['ios', 'android', 'web']);

export const shiftModeEnum = pgEnum('shift_mode', ['day', 'night']);
export const energyLevelEnum = pgEnum('energy_level', ['high', 'normal', 'tired']);
export const taskPriorityEnum = pgEnum('task_priority', ['low', 'medium', 'high', 'critical']);
export const taskStatusEnum = pgEnum('task_status', ['todo', 'in_progress', 'blocked', 'done', 'rolled_over']);

export const incomeSourceEnum = pgEnum('income_source', ['salary', 'freelance', 'product', 'other']);
export const invoiceStatusEnum = pgEnum('invoice_status', ['draft', 'sent', 'paid', 'overdue', 'cancelled']);
export const paymentGatewayEnum = pgEnum('payment_gateway', ['mpesa_daraja', 'paystack', 'stripe', 'cash', 'bank']);
// 'transfer' = money moved into/out of a savings bucket; excluded from income/expense totals.
export const transactionTypeEnum = pgEnum('transaction_type', ['income', 'expense', 'transfer']);
export const stkRequestStatusEnum = pgEnum('stk_request_status', [
  'pending', 'success', 'failed', 'cancelled', 'timeout',
]);

export const projectStatusEnum = pgEnum('project_status', ['active', 'frozen', 'maintenance', 'shipped', 'archived']);
export const boardColumnEnum = pgEnum('board_column', ['backlog', 'in_progress', 'testing', 'done']);
export const ventureNoteKindEnum = pgEnum('venture_note_kind', [
  'brand_asset', 'registration_step', 'milestone', 'strategy', 'other',
]);

export const monitorTargetTypeEnum = pgEnum('monitor_target_type', ['website', 'api', 'vps_node', 'pm2_process', 'ssl_cert']);
export const healthStatusEnum = pgEnum('health_status', ['up', 'degraded', 'down', 'unknown']);
export const alertChannelEnum = pgEnum('alert_channel', ['telegram', 'email', 'both']);
export const securityEventTypeEnum = pgEnum('security_event_type', [
  'ssh_failed_login', 'ssh_invalid_user', 'ssh_login_success', 'other',
]);

export const studyStatusEnum = pgEnum('study_status', ['planned', 'in_progress', 'completed', 'paused']);
export const studyFormatEnum = pgEnum('study_format', ['course', 'book', 'lab', 'video', 'article']);
export const reviewPeriodEnum = pgEnum('review_period', ['weekly', 'monthly']);
export const vaultItemTypeEnum = pgEnum('vault_item_type', ['id_scan', 'certificate', 'degree', 'env_backup', 'ssh_key', 'credential', 'other']);
export const billingCycleEnum = pgEnum('billing_cycle', ['monthly', 'quarterly', 'yearly', 'one_time']);
export const mediaAlbumTypeEnum = pgEnum('media_album_type', ['personal', 'project', 'field_work', 'receipt', 'milestone']);
export const ruleCategoryEnum = pgEnum('rule_category', ['freelance_pricing', 'client_red_flag', 'engineering_standard', 'life_goal']);
export const gearStatusEnum = pgEnum('gear_status', ['healthy', 'needs_service', 'repairing', 'retired', 'wishlist']);
export const gearCategoryEnum = pgEnum('gear_category', ['laptop', 'phone', 'router', 'tool', 'other']);
export const commChannelEnum = pgEnum('comm_channel', ['whatsapp', 'email', 'call', 'sms', 'telegram']);
export const brainDumpConversionEnum = pgEnum('brain_dump_conversion', ['task', 'board_item', 'milestone', 'snippet', 'note']);
export const notificationStatusEnum = pgEnum('notification_status', ['pending', 'sent', 'failed', 'suppressed']);
export const notificationCategoryEnum = pgEnum('notification_category', [
  'monitor_down', 'monitor_recovery', 'ssl_expiry', 'renewal', 'followup',
  'burnout_warning', 'backup_check', 'login_challenge',
  'security_event', 'document_expiry',
]);
export const offlineOperationEnum = pgEnum('offline_operation', ['create', 'update', 'delete']);
export const authTokenPurposeEnum = pgEnum('auth_token_purpose', ['password_reset', 'email_verification']);

export const playbookGoalHorizonEnum = pgEnum('playbook_goal_horizon', [
  'one_year',
  'five_year',
]);

// ============================================================================
// SECTION 2 — AUTH: USERS, SETTINGS, IDENTITIES, SESSIONS, REFRESH TOKENS
// ============================================================================
export const playbookGoals = pgTable(
  'playbook_goals',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    horizon: playbookGoalHorizonEnum('horizon').notNull(),

    title: text('title').notNull(),

    isDone: boolean('is_done').notNull().default(false),

    sortOrder: integer('sort_order').notNull().default(0),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // "Give me the user's goals for one horizon, in display order"
    index('playbook_goals_user_horizon_idx').on(t.userId, t.horizon),

    // Exact composite for: WHERE user_id = $1 ORDER BY horizon, sort_order
    index('playbook_goals_user_sort_idx').on(
      t.userId,
      t.horizon,
      t.sortOrder
    ),

    // Safety net against reorder bugs
    check(
      'playbook_goals_sort_order_nonneg',
      sql`sort_order >= 0`
    ),
  ]
);


export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(), // canonical business email (unique constraint = the index)
    role: userRoleEnum('role').notNull().default('member'),
    maxConcurrentSessions: integer('max_concurrent_sessions').notNull().default(2),
    timezone: text('timezone').notNull().default('Africa/Nairobi'),
    preferredCurrency: text('preferred_currency').notNull().default('KES'),
    defaultPomodoroMinutes: integer('default_pomodoro_minutes').notNull().default(45),
    defaultBreakMinutes: integer('default_break_minutes').notNull().default(10),
    dailyRuleOfThreeLimit: integer('daily_rule_of_three_limit').notNull().default(3),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Single-owner lock: at most one 'owner' row can exist in the entire DB.
    uniqueIndex('users_single_owner_idx')
      .on(t.role)
      .where(sql`role = 'owner'`),
    check('users_rule3_limit_range', sql`daily_rule_of_three_limit BETWEEN 1 AND 3`),
    check('users_max_sessions_positive', sql`max_concurrent_sessions >= 1`),
  ]
);

/**
 * Per-user settings that several modules need: notification targets, quiet hours,
 * hydration/meal reminder times, burnout thresholds, and the vault's secondary PIN.
 * One row per user.
 */
export const userSettings = pgTable(
  'user_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    telegramChatId: text('telegram_chat_id'),
    notificationEmail: text('notification_email'),
    quietHoursStart: time('quiet_hours_start'),
    quietHoursEnd: time('quiet_hours_end'),
    hydrationReminderTimes: text('hydration_reminder_times').array().notNull().default([]), // 'HH:MM'
    mealReminderTimes: text('meal_reminder_times').array().notNull().default([]),           // 'HH:MM'
    sleepWarningThresholdHours: real('sleep_warning_threshold_hours').notNull().default(6),
    sleepWarningConsecutiveNights: integer('sleep_warning_consecutive_nights').notNull().default(2),
    // Vault secondary lock (Argon2id hash of the PIN) + brute-force lockout.
    vaultPinHash: text('vault_pin_hash'),
    vaultPinFailedAttempts: integer('vault_pin_failed_attempts').notNull().default(0),
    vaultLockedUntil: timestamp('vault_locked_until', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  }
);

/**
 * One row per (user, auth method).
 * A single user can hold BOTH a Clerk identity and a local password identity.
 */
export const userAuthIdentities = pgTable(
  'user_auth_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: authProviderEnum('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(), // clerk user_id OR 'local:' + lower(email)
    email: text('email'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    passwordHash: text('password_hash'),                // Argon2id; NULL for clerk
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    isPrimary: boolean('is_primary').notNull().default(false),
    // Brute-force protection for local (password) identities.
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('auth_identities_provider_uid_idx').on(t.provider, t.providerUserId),
    uniqueIndex('auth_identities_user_provider_idx').on(t.userId, t.provider),
    // At most one primary identity per user.
    uniqueIndex('auth_identities_one_primary_idx')
      .on(t.userId)
      .where(sql`is_primary = true`),
    index('auth_identities_email_idx').on(t.email),
    check(
      'auth_identities_password_presence',
      sql`(provider = 'local' AND password_hash IS NOT NULL) OR (provider = 'clerk' AND password_hash IS NULL)`
    ),
  ]
);

/**
 * Device/session tracking — SHARED for both auth paths.
 * `isDefaultDevice` lives ONLY here (single source of truth); push tokens join via deviceId.
 */
export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clerkSessionId: text('clerk_session_id'),
    deviceId: text('device_id').notNull(),
    deviceName: text('device_name'),
    clientApp: text('client_app').notNull().default('mobile'), // 'web' | 'mobile'
    isDefaultDevice: boolean('is_default_device').notNull().default(false),
    deviceInfo: text('device_info'),
    ipAddress: text('ip_address'),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('user_sessions_user_idx').on(t.userId),
    index('user_sessions_user_active_idx').on(t.userId, t.revokedAt, t.expiresAt),
    uniqueIndex('user_sessions_clerk_idx')
      .on(t.clerkSessionId)
      .where(sql`clerk_session_id IS NOT NULL`),
    // One live session per device; a new login on the same device must revoke the old one first.
    uniqueIndex('user_sessions_user_device_live_idx')
      .on(t.userId, t.deviceId)
      .where(sql`revoked_at IS NULL`),
    // One default device per user (among live sessions).
    uniqueIndex('user_sessions_one_default_idx')
      .on(t.userId)
      .where(sql`is_default_device = true AND revoked_at IS NULL`),
  ]
);

/**
 * Custom-JWT refresh tokens. Access tokens are stateless (15 min, not stored).
 * Refresh tokens rotate on every use; `familyId` groups a login chain so a
 * replayed token revokes the whole family (reuse detection).
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => userSessions.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull(), // sha256 of opaque token
    replacedByTokenId: uuid('replaced_by_token_id').references((): AnyPgColumn => refreshTokens.id, {
      onDelete: 'set null',
    }),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'), // 'logout' | 'rotation' | 'reuse_detected' | 'admin'
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_idx').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId, t.revokedAt),
    index('refresh_tokens_family_idx').on(t.familyId),
    index('refresh_tokens_session_idx').on(t.sessionId),
  ]
);

/**
 * Short-lived one-time secrets: password-reset tokens and email-verification codes.
 * Only an HMAC of the secret is stored (never the raw value). `attemptCount`
 * throttles guessing of short numeric codes.
 */
export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: authTokenPurposeEnum('purpose').notNull(),
    tokenHash: text('token_hash').notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('auth_tokens_hash_idx').on(t.tokenHash),
    index('auth_tokens_user_purpose_idx').on(t.userId, t.purpose, t.consumedAt),
    index('auth_tokens_expires_idx').on(t.expiresAt),
  ]
);

/**
 * NOTE: hash `otpCodeHash` with HMAC-SHA256 using a server-side secret (a plain
 * sha256 of a 6-digit code is trivially brute-forced if the DB leaks), and rely
 * on attemptCount/maxAttempts to stop online guessing.
 */
export const loginChallenges = pgTable(
  'login_challenges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notifiedSessionId: uuid('notified_session_id').references(() => userSessions.id, { onDelete: 'set null' }),
    targetDeviceId: text('target_device_id').notNull(),
    targetDeviceName: text('target_device_name'),
    targetApp: text('target_app').notNull().default('other_app'),
    ipAddress: text('ip_address'),
    otpCodeHash: text('otp_code_hash').notNull(),
    status: loginChallengeStatusEnum('status').notNull().default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    defaultDeviceNotifiedAt: timestamp('default_device_notified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('login_challenges_user_status_idx').on(t.userId, t.status),
    index('login_challenges_expires_idx').on(t.expiresAt),
  ]
);

export const devicePushTokens = pgTable(
  'device_push_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => userSessions.id, { onDelete: 'set null' }),
    deviceId: text('device_id').notNull(),
    platform: pushPlatformEnum('platform').notNull(),
    expoPushToken: text('expo_push_token').notNull().unique(),
    // default-device flag removed: it lives on user_sessions (join by deviceId).
    isActive: boolean('is_active').notNull().default(true),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('device_push_user_device_idx').on(t.userId, t.deviceId),
    index('device_push_user_active_idx').on(t.userId, t.isActive),
  ]
);

// ============================================================================
// CAT 1, 6, 9, 10, 13, 15 — ROUTINE, BRAIN DUMP, HEALTH, PRIORITY, FIELD NOTES, RE-ENTRY
// ============================================================================

export const dailyTasks = pgTable(
  'daily_tasks',
  {
    id: uuid('id').defaultRandom().primaryKey(), // client may supply (offline create)
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    rolledOverFromId: uuid('rolled_over_from_id').references((): AnyPgColumn => dailyTasks.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    notes: text('notes'),
    shiftMode: shiftModeEnum('shift_mode').notNull().default('night'),
    priority: taskPriorityEnum('priority').notNull().default('medium'),
    status: taskStatusEnum('status').notNull().default('todo'),
    isHeavyTask: boolean('is_heavy_task').notNull().default(true),
    isRuleOfThree: boolean('is_rule_of_three').notNull().default(false),
    ruleOfThreeOrder: integer('rule_of_three_order'),
    scheduledDate: date('scheduled_date').notNull(),
    estimatedMinutes: integer('estimated_minutes').default(45),
    actualMinutes: integer('actual_minutes').default(0),
    rolloverReason: text('rollover_reason'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('daily_tasks_user_date_idx').on(t.userId, t.scheduledDate),
    index('daily_tasks_user_rule3_idx').on(t.userId, t.scheduledDate, t.isRuleOfThree),
    index('daily_tasks_project_idx').on(t.projectId),
    index('daily_tasks_sync_idx').on(t.userId, t.updatedAt),
    // Rule-of-3 slots unique per user/day (soft-deleted rows don't hold a slot).
    uniqueIndex('daily_tasks_rule3_slot_idx')
      .on(t.userId, t.scheduledDate, t.ruleOfThreeOrder)
      .where(sql`is_rule_of_three = true AND rule_of_three_order IS NOT NULL AND deleted_at IS NULL`),
    check(
      'daily_tasks_rule3_order_range',
      sql`rule_of_three_order IS NULL OR rule_of_three_order BETWEEN 1 AND 3`
    ),
  ]
);

export const energyCheckIns = pgTable(
  'energy_check_ins',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    checkInDate: date('check_in_date').notNull(),
    shiftMode: shiftModeEnum('shift_mode').notNull().default('day'),
    energyLevel: energyLevelEnum('energy_level').notNull(),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    uniqueIndex('energy_check_ins_user_date_idx')
      .on(t.userId, t.checkInDate)
      .where(sql`deleted_at IS NULL`),
    index('energy_check_ins_sync_idx').on(t.userId, t.updatedAt),
  ]
);

export const focusSessions = pgTable(
  'focus_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').references(() => dailyTasks.id, { onDelete: 'set null' }),
    focusMinutes: integer('focus_minutes').notNull().default(45),
    breakMinutes: integer('break_minutes').notNull().default(10),
    completedFullCycle: boolean('completed_full_cycle').notNull().default(false),
    summaryNote: text('summary_note'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('focus_sessions_user_started_idx').on(t.userId, t.startedAt),
    index('focus_sessions_task_idx').on(t.taskId),
    index('focus_sessions_sync_idx').on(t.userId, t.updatedAt),
  ]
);

export const brainDumps = pgTable(
  'brain_dumps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    tags: text('tags').array().notNull().default([]),
    isProcessed: boolean('is_processed').notNull().default(false),
    convertedToType: brainDumpConversionEnum('converted_to_type'),
    convertedToId: uuid('converted_to_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('brain_dumps_user_processed_idx').on(t.userId, t.isProcessed),
    index('brain_dumps_sync_idx').on(t.userId, t.updatedAt),
  ]
);

/** Field-work notes logged offline from the mobile app (Cat 13). */
export const fieldNotes = pgTable(
  'field_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title'),
    body: text('body').notNull(),
    noteDate: date('note_date').notNull(),
    tags: text('tags').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('field_notes_user_date_idx').on(t.userId, t.noteDate),
    index('field_notes_project_idx').on(t.projectId),
    index('field_notes_sync_idx').on(t.userId, t.updatedAt),
    index('field_notes_tags_gin').using('gin', t.tags),
  ]
);

export const healthLogs = pgTable(
  'health_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    logDate: date('log_date').notNull(),
    sleepHours: real('sleep_hours'),
    burnoutWarningTriggered: boolean('burnout_warning_triggered').notNull().default(false),
    waterGlasses: integer('water_glasses').notNull().default(0),
    mealsLogged: integer('meals_logged').notNull().default(0),
    workedOut: boolean('worked_out').notNull().default(false),
    workoutNote: text('workout_note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    uniqueIndex('health_logs_user_date_idx')
      .on(t.userId, t.logDate)
      .where(sql`deleted_at IS NULL`),
    index('health_logs_sync_idx').on(t.userId, t.updatedAt),
    check('health_logs_sleep_range', sql`sleep_hours IS NULL OR (sleep_hours >= 0 AND sleep_hours <= 24)`),
  ]
);

export const contextBookmarks = pgTable(
  'context_bookmarks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    contextLabel: text('context_label').notNull(),
    lastFileOrArea: text('last_file_or_area'),
    lastStopSummary: text('last_stop_summary').notNull(),
    nextResumeCommand: text('next_resume_command'),
    blockerNote: text('blocker_note'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    isResolved: boolean('is_resolved').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('context_bookmarks_user_resolved_idx').on(t.userId, t.isResolved),
    index('context_bookmarks_project_idx').on(t.projectId),
    index('context_bookmarks_sync_idx').on(t.userId, t.updatedAt),
  ]
);

// ============================================================================
// CAT 2 & 12 — MONEY, INVOICES, M-PESA, SAVINGS, SUBSCRIPTIONS, PAYMENT EVENTS
// ============================================================================

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    company: text('company'),
    email: text('email'),
    phone: text('phone'),
    currency: text('currency').notNull().default('KES'),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('clients_user_idx').on(t.userId)]
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // RESTRICT: you can't delete a client that still has invoices (financial records).
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    invoiceNumber: text('invoice_number').notNull(),
    title: text('title').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('KES'),
    status: invoiceStatusEnum('status').notNull().default('draft'),
    gateway: paymentGatewayEnum('gateway').default('mpesa_daraja'),
    paymentReference: text('payment_reference'),
    issuedDate: date('issued_date').notNull(),
    dueDate: date('due_date').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('invoices_user_number_idx').on(t.userId, t.invoiceNumber),
    index('invoices_user_status_idx').on(t.userId, t.status),
    index('invoices_status_due_idx').on(t.status, t.dueDate),
    index('invoices_client_idx').on(t.clientId),
    check('invoices_amount_positive', sql`amount > 0`),
    check('invoices_paid_within_amount', sql`amount_paid >= 0 AND amount_paid <= amount`),
    check('invoices_due_after_issue', sql`due_date >= issued_date`),
  ]
);

/**
 * M-Pesa STK Push request ledger. The Daraja callback carries only
 * MerchantRequestID/CheckoutRequestID (no invoice id), so this table is how a
 * callback is matched back to its invoice.
 */
export const mpesaStkRequests = pgTable(
  'mpesa_stk_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    merchantRequestId: text('merchant_request_id').notNull(),
    checkoutRequestId: text('checkout_request_id').notNull(),
    phoneNumber: text('phone_number').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    status: stkRequestStatusEnum('status').notNull().default('pending'),
    resultCode: integer('result_code'),
    resultDesc: text('result_desc'),
    mpesaReceiptNumber: text('mpesa_receipt_number'),
    rawCallback: jsonb('raw_callback'),
    createdAt: createdAt(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('mpesa_stk_checkout_idx').on(t.checkoutRequestId),
    uniqueIndex('mpesa_stk_receipt_idx')
      .on(t.mpesaReceiptNumber)
      .where(sql`mpesa_receipt_number IS NOT NULL`),
    index('mpesa_stk_invoice_idx').on(t.invoiceId),
    index('mpesa_stk_status_idx').on(t.status, t.createdAt),
    check('mpesa_stk_amount_positive', sql`amount > 0`),
  ]
);

/**
 * Every inbound webhook is persisted before processing — audit trail AND
 * idempotency source of truth. If `(provider, providerEventId)` already exists,
 * the handler short-circuits with 200 OK.
 */
export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: paymentGatewayEnum('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    amount: numeric('amount', { precision: 12, scale: 2 }),
    currency: text('currency'),
    rawPayload: jsonb('raw_payload').notNull(),
    signatureValid: boolean('signature_valid').notNull().default(false),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    processingError: text('processing_error'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('payment_events_provider_event_idx').on(t.provider, t.providerEventId),
    index('payment_events_invoice_idx').on(t.invoiceId),
  ]
);

export const savingsBuckets = pgTable(
  'savings_buckets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    targetAmount: numeric('target_amount', { precision: 12, scale: 2 }).notNull(),
    // Cached value: update it in the SAME DB transaction as the 'transfer' money_transaction.
    currentAmount: numeric('current_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('KES'),
    targetDate: date('target_date'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('savings_buckets_user_idx').on(t.userId),
    check('savings_target_positive', sql`target_amount > 0`),
    check('savings_current_nonnegative', sql`current_amount >= 0`),
  ]
);

export const moneyTransactions = pgTable(
  'money_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    savingsBucketId: uuid('savings_bucket_id').references(() => savingsBuckets.id, { onDelete: 'set null' }),
    type: transactionTypeEnum('type').notNull(),
    incomeSource: incomeSourceEnum('income_source'),
    categoryLabel: text('category_label').notNull(),
    description: text('description'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('KES'),
    gateway: paymentGatewayEnum('gateway'),
    externalRef: text('external_ref'),
    transactionDate: date('transaction_date').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('money_tx_user_date_idx').on(t.userId, t.transactionDate),
    index('money_tx_user_type_idx').on(t.userId, t.type),
    index('money_tx_invoice_idx').on(t.invoiceId),
    index('money_tx_bucket_idx').on(t.savingsBucketId),
    // Webhook idempotency: one transaction per (gateway, external ref).
    uniqueIndex('money_tx_gateway_ref_idx')
      .on(t.gateway, t.externalRef)
      .where(sql`external_ref IS NOT NULL AND gateway IS NOT NULL`),
    check('money_tx_amount_positive', sql`amount > 0`),
    check('money_tx_income_source_only_income', sql`type = 'income' OR income_source IS NULL`),
  ]
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    provider: text('provider'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('KES'),
    billingCycle: billingCycleEnum('billing_cycle').notNull().default('monthly'),
    nextRenewalDate: date('next_renewal_date').notNull(),
    alertDaysBefore: integer('alert_days_before').notNull().default(3),
    lastAlertSentAt: timestamp('last_alert_sent_at', { withTimezone: true }),
    autoRenew: boolean('auto_renew').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('subscriptions_renewal_job_idx').on(t.isActive, t.nextRenewalDate),
    index('subscriptions_user_idx').on(t.userId),
    check('subscriptions_amount_nonnegative', sql`amount >= 0`),
    check('subscriptions_alert_days_range', sql`alert_days_before BETWEEN 0 AND 60`),
  ]
);

// ============================================================================
// CAT 3, 4, 16, 17 — PROJECTS, WATCHDOG, NOTIFICATIONS, COMMS, GEAR
// ============================================================================

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    // Freeze state = status 'frozen' + frozenUntil (no separate isFrozen flag).
    status: projectStatusEnum('status').notNull().default('active'),
    frozenUntil: date('frozen_until'),
    isVentureVault: boolean('is_venture_vault').notNull().default(false),
    repoUrl: text('repo_url'),
    liveUrl: text('live_url'),
    techStack: text('tech_stack').array().notNull().default([]),
    nextThreeActions: text('next_three_actions').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('projects_user_slug_idx').on(t.userId, t.slug),
    index('projects_user_status_idx').on(t.userId, t.status),
    index('projects_client_idx').on(t.clientId),
    check('projects_frozen_until_needs_status', sql`frozen_until IS NULL OR status = 'frozen'`),
  ]
);

export const projectBoardItems = pgTable(
  'project_board_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    details: text('details'),
    column: boardColumnEnum('column').notNull().default('backlog'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('project_board_items_project_col_idx').on(t.projectId, t.column)]
);

/**
 * Stack Group / venture vision vault content (brand assets, registration steps,
 * long-term milestones, strategy notes). Link to the project flagged isVentureVault.
 */
export const ventureNotes = pgTable(
  'venture_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    kind: ventureNoteKindEnum('kind').notNull().default('strategy'),
    title: text('title').notNull(),
    body: text('body'),
    isDone: boolean('is_done').notNull().default(false),
    dueDate: date('due_date'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('venture_notes_user_kind_idx').on(t.userId, t.kind),
    index('venture_notes_project_idx').on(t.projectId),
  ]
);

export const codeSnippets = pgTable(
  'code_snippets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    languageOrShell: text('language_or_shell').notNull(),
    commandOrCode: text('command_or_code').notNull(),
    explanation: text('explanation'),
    tags: text('tags').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('code_snippets_user_idx').on(t.userId),
    index('code_snippets_tags_gin').using('gin', t.tags),
    // Full-text search over title/code/explanation. If drizzle-kit rejects this
    // expression index, create it in a custom SQL migration instead.
    index('code_snippets_fts_idx').using(
      'gin',
      sql`to_tsvector('english', coalesce(title, '') || ' ' || coalesce(command_or_code, '') || ' ' || coalesce(explanation, ''))`
    ),
  ]
);

export const monitorTargets = pgTable(
  'monitor_targets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    targetType: monitorTargetTypeEnum('target_type').notNull(),
    endpointOrHost: text('endpoint_or_host').notNull(),
    httpMethod: text('http_method').notNull().default('GET'),
    expectedStatusCode: integer('expected_status_code').notNull().default(200),
    timeoutSeconds: integer('timeout_seconds').notNull().default(10),
    checkIntervalSeconds: integer('check_interval_seconds').notNull().default(300),
    // Alert only after N consecutive failures (avoids flapping alerts).
    failureThreshold: integer('failure_threshold').notNull().default(3),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    alertChannel: alertChannelEnum('alert_channel').notNull().default('both'),
    currentStatus: healthStatusEnum('current_status').notNull().default('unknown'),
    lastResponseMs: integer('last_response_ms'),
    sslExpiresAt: timestamp('ssl_expires_at', { withTimezone: true }),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('monitor_targets_poll_idx').on(t.isActive, t.lastCheckedAt),
    index('monitor_targets_project_idx').on(t.projectId),
    check('monitor_targets_interval_min', sql`check_interval_seconds >= 30`),
    check('monitor_targets_threshold_min', sql`failure_threshold >= 1`),
  ]
);

/**
 * Append-only check history — powers uptime %, latency graphs and SLA rollups.
 * Grows fast (288 rows/day per 5-min target): add a retention job (e.g. delete
 * raw rows > 30 days, keep daily rollups).
 */
export const monitorChecks = pgTable(
  'monitor_checks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    targetId: uuid('target_id')
      .notNull()
      .references(() => monitorTargets.id, { onDelete: 'cascade' }),
    status: healthStatusEnum('status').notNull(),
    httpStatusCode: integer('http_status_code'),
    responseMs: integer('response_ms'),
    errorMessage: text('error_message'),
    checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('monitor_checks_target_checked_idx').on(t.targetId, t.checkedAt)]
);

export const monitorIncidents = pgTable(
  'monitor_incidents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    targetId: uuid('target_id')
      .notNull()
      .references(() => monitorTargets.id, { onDelete: 'cascade' }),
    status: healthStatusEnum('status').notNull(),
    summary: text('summary').notNull(),
    rawLog: text('raw_log'),
    alertSent: boolean('alert_sent').notNull().default(false),
    detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    index('monitor_incidents_target_detected_idx').on(t.targetId, t.detectedAt),
    // At most ONE open incident per target.
    uniqueIndex('monitor_incidents_one_open_idx')
      .on(t.targetId)
      .where(sql`resolved_at IS NULL`),
  ]
);

/** Suspicious SSH / host security events reported by the VPS agent (Cat 04). */
export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id').references(() => monitorTargets.id, { onDelete: 'set null' }),
    eventType: securityEventTypeEnum('event_type').notNull(),
    sourceIp: text('source_ip'),
    username: text('username'),
    hostname: text('hostname'),
    attemptCount: integer('attempt_count').notNull().default(1),
    rawLog: text('raw_log'),
    alertSent: boolean('alert_sent').notNull().default(false),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('security_events_user_occurred_idx').on(t.userId, t.occurredAt),
    index('security_events_ip_idx').on(t.sourceIp, t.occurredAt),
    index('security_events_type_idx').on(t.eventType, t.occurredAt),
  ]
);

/**
 * Unified notification ledger. Dedupe via `dedupeKey`
 * (e.g. 'monitor_down:<targetId>:2026-12-03T14') — the unique index makes a
 * duplicate insert a no-op/conflict instead of relying on service-layer checks.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: alertChannelEnum('channel').notNull(),
    category: notificationCategoryEnum('category').notNull(),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    dedupeKey: text('dedupe_key'),
    title: text('title').notNull(),
    body: text('body'),
    status: notificationStatusEnum('status').notNull().default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    errorMessage: text('error_message'),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_dedupe_idx').on(t.userId, t.category, t.entityType, t.entityId, t.createdAt),
    index('notifications_status_idx').on(t.status, t.createdAt),
    uniqueIndex('notifications_dedupe_key_idx')
      .on(t.userId, t.dedupeKey)
      .where(sql`dedupe_key IS NOT NULL`),
  ]
);

export const communicationLogs = pgTable(
  'communication_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }), // unpaid-invoice nudges
    channel: commChannelEnum('channel').notNull().default('whatsapp'),
    summary: text('summary').notNull(),
    agreedScopeOrDecision: text('agreed_scope_or_decision'),
    followUpDate: date('follow_up_date'),
    followUpCompleted: boolean('follow_up_completed').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('comm_logs_user_followup_idx').on(t.userId, t.followUpDate, t.followUpCompleted),
    index('comm_logs_client_idx').on(t.clientId),
    index('comm_logs_project_idx').on(t.projectId),
  ]
);

export const gearItems = pgTable(
  'gear_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: gearCategoryEnum('category').notNull(),
    specsOrModel: text('specs_or_model'),
    status: gearStatusEnum('status').notNull().default('healthy'), // includes 'wishlist'
    maintenanceNotes: text('maintenance_notes'),
    lastBackupVerifiedAt: timestamp('last_backup_verified_at', { withTimezone: true }),
    nextBackupCheckAt: timestamp('next_backup_check_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('gear_items_backup_due_idx').on(t.userId, t.nextBackupCheckAt)]
);

// ============================================================================
// CAT 5, 7, 8, 11, 13, 14, 18, 19 — STUDY, REVIEWS, WINS, VAULT, SYNC, MEDIA
// ============================================================================

export const studyTopics = pgTable(
  'study_topics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    colorHex: text('color_hex').default('#C9A24D'),
    createdAt: createdAt(),
  },
  (t) => [index('study_topics_user_idx').on(t.userId)]
);

export const studyItems = pgTable(
  'study_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    topicId: uuid('topic_id').references(() => studyTopics.id, { onDelete: 'set null' }),
    subjectLabel: text('subject_label').notNull(),
    formatType: studyFormatEnum('format_type').notNull().default('course'),
    title: text('title').notNull(),
    status: studyStatusEnum('status').notNull().default('in_progress'),
    progressPercent: integer('progress_percent').notNull().default(0),
    currentModuleOrPage: text('current_module_or_page'),
    notes: text('notes'),
    keyTakeaways: text('key_takeaways'),
    practicalApplication: text('practical_application'),
    nextStudyAction: text('next_study_action'),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    index('study_items_user_topic_idx').on(t.userId, t.topicId),
    index('study_items_user_subject_idx').on(t.userId, t.subjectLabel),
    check('study_items_progress_range', sql`progress_percent BETWEEN 0 AND 100`),
  ]
);

/** Security hardening checklist for personal web apps (Cat 05). */
export const securityChecklistItems = pgTable(
  'security_checklist_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    category: text('category').notNull().default('general'), // e.g. 'headers', 'auth', 'server', 'dependencies'
    title: text('title').notNull(),
    description: text('description'),
    isDone: boolean('is_done').notNull().default(false),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sec_checklist_user_project_idx').on(t.userId, t.projectId),
    index('sec_checklist_user_done_idx').on(t.userId, t.isDone),
  ]
);

export const periodicReviews = pgTable(
  'periodic_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    periodType: reviewPeriodEnum('period_type').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    tasksCompleted: integer('tasks_completed').notNull().default(0),
    tasksDeferred: integer('tasks_deferred').notNull().default(0),
    totalFocusMinutes: integer('total_focus_minutes').notNull().default(0),
    incomeTotal: numeric('income_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    expenseTotal: numeric('expense_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    highlights: text('highlights'),
    lessonsLearned: text('lessons_learned'),
    nextPeriodFocus: text('next_period_focus'),
    // Monthly closeout: the theme for the coming month.
    primaryTheme: text('primary_theme'),
    // Free-form rollup: project attention distribution, savings snapshot,
    // milestones achieved, archived backlog count, etc.
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('periodic_reviews_user_period_idx').on(t.userId, t.periodType, t.periodStart),
    check('periodic_reviews_period_order', sql`period_end >= period_start`),
  ]
);

export const milestones = pgTable(
  'milestones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    domain: text('domain').notNull().default('career'),
    description: text('description'),
    achievedDate: date('achieved_date').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('milestones_user_date_idx').on(t.userId, t.achievedDate)]
);

/**
 * Encrypted at the application layer (AES-256-GCM). `authTag` is stored
 * explicitly. Keep the master key OUT of the database and OUT of the same repo/
 * env file as the DB URL where possible; `keyVersion` supports rotation.
 */
export const vaultItems = pgTable(
  'vault_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    itemType: vaultItemTypeEnum('item_type').notNull(),
    encryptedPayload: text('encrypted_payload').notNull(),
    encryptionIv: text('encryption_iv').notNull(),
    authTag: text('auth_tag').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    algorithm: text('algorithm').notNull().default('aes-256-gcm'),
    storageUrlOrRef: text('storage_url_or_ref'),
    expiresAt: date('expires_at'),
    requiresSecondaryLock: boolean('requires_secondary_lock').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('vault_items_user_type_idx').on(t.userId, t.itemType),
    index('vault_items_expiry_idx').on(t.expiresAt),
  ]
);

/**
 * Server-side receipt ledger for offline mutations.
 * `receivedAt` = when the server accepted the mutation.
 * `appliedAt`  = when the server's state reflects it (NULL = still pending).
 */
export const offlineSyncQueue = pgTable(
  'offline_sync_queue',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientMutationId: text('client_mutation_id').notNull().unique(),
    deviceId: text('device_id').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    operation: offlineOperationEnum('operation').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    applyError: text('apply_error'),
  },
  (t) => [
    index('offline_sync_user_device_idx').on(t.userId, t.deviceId),
    index('offline_sync_pending_idx').on(t.userId, t.appliedAt),
    index('offline_sync_entity_idx').on(t.entityType, t.entityId),
  ]
);

export const playbookRules = pgTable(
  'playbook_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: ruleCategoryEnum('category').notNull(),
    title: text('title').notNull(),
    ruleBody: text('rule_body').notNull(),
    isPinned: boolean('is_pinned').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('playbook_rules_user_category_idx').on(t.userId, t.category)]
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    milestoneId: uuid('milestone_id').references(() => milestones.id, { onDelete: 'set null' }),
    projectBoardItemId: uuid('project_board_item_id').references(() => projectBoardItems.id, { onDelete: 'set null' }),
    moneyTransactionId: uuid('money_transaction_id').references(() => moneyTransactions.id, { onDelete: 'set null' }), // receipts
    albumType: mediaAlbumTypeEnum('album_type').notNull().default('personal'),
    title: text('title'),
    caption: text('caption'),
    cloudinaryPublicId: text('cloudinary_public_id').notNull().unique(),
    // Optional cache only. Signed URLs are generated at read time from
    // cloudinaryPublicId. NEVER use this for access control.
    secureUrl: text('secure_url'),
    mimeType: text('mime_type').notNull().default('image/jpeg'),
    fileSizeBytes: integer('file_size_bytes'),
    tags: text('tags').array().notNull().default([]),
    capturedAt: timestamp('captured_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index('media_assets_user_album_idx').on(t.userId, t.albumType),
    index('media_assets_project_idx').on(t.projectId),
    index('media_assets_board_item_idx').on(t.projectBoardItemId),
    index('media_assets_milestone_idx').on(t.milestoneId),
    index('media_assets_money_tx_idx').on(t.moneyTransactionId),
    index('media_assets_sync_idx').on(t.userId, t.updatedAt),
    index('media_assets_tags_gin').using('gin', t.tags),
  ]
);

// ============================================================================
// RELATIONS
// ============================================================================
export const playbookGoalsRelations = relations(
  playbookGoals,
  ({ one }) => ({
    user: one(users, {
      fields: [playbookGoals.userId],
      references: [users.id],
    }),
  })
);


export const usersRelations = relations(users, ({ one, many }) => ({
  settings: one(userSettings, { fields: [users.id], references: [userSettings.userId] }),
  authIdentities: many(userAuthIdentities),
  sessions: many(userSessions),

  refreshTokens: many(refreshTokens),
  authTokens: many(authTokens),
  loginChallenges: many(loginChallenges),
  devicePushTokens: many(devicePushTokens),
  dailyTasks: many(dailyTasks),
  energyCheckIns: many(energyCheckIns),
  focusSessions: many(focusSessions),
  brainDumps: many(brainDumps),
  fieldNotes: many(fieldNotes),
  healthLogs: many(healthLogs),
  contextBookmarks: many(contextBookmarks),
  clients: many(clients),
  invoices: many(invoices),
  mpesaStkRequests: many(mpesaStkRequests),
  savingsBuckets: many(savingsBuckets),
  moneyTransactions: many(moneyTransactions),
  subscriptions: many(subscriptions),
  projects: many(projects),
  ventureNotes: many(ventureNotes),
  codeSnippets: many(codeSnippets),
  monitorTargets: many(monitorTargets),
  securityEvents: many(securityEvents),
  notifications: many(notifications),
  communicationLogs: many(communicationLogs),
  gearItems: many(gearItems),
  studyTopics: many(studyTopics),
  studyItems: many(studyItems),
  securityChecklistItems: many(securityChecklistItems),
  periodicReviews: many(periodicReviews),
  milestones: many(milestones),
  vaultItems: many(vaultItems),
  offlineSyncQueue: many(offlineSyncQueue),
  playbookRules: many(playbookRules),
  mediaAssets: many(mediaAssets),
}));

export const userSettingsRelations = relations(userSettings, ({ one }) => ({
  user: one(users, { fields: [userSettings.userId], references: [users.id] }),
}));

export const userAuthIdentitiesRelations = relations(userAuthIdentities, ({ one }) => ({
  user: one(users, { fields: [userAuthIdentities.userId], references: [users.id] }),
}));

export const userSessionsRelations = relations(userSessions, ({ one, many }) => ({
  user: one(users, { fields: [userSessions.userId], references: [users.id] }),
  refreshTokens: many(refreshTokens),
  notifiedChallenges: many(loginChallenges),
  pushTokens: many(devicePushTokens),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
  session: one(userSessions, { fields: [refreshTokens.sessionId], references: [userSessions.id] }),
}));

export const authTokensRelations = relations(authTokens, ({ one }) => ({
  user: one(users, { fields: [authTokens.userId], references: [users.id] }),
}));

export const loginChallengesRelations = relations(loginChallenges, ({ one }) => ({
  user: one(users, { fields: [loginChallenges.userId], references: [users.id] }),
  notifiedSession: one(userSessions, { fields: [loginChallenges.notifiedSessionId], references: [userSessions.id] }),
}));

export const devicePushTokensRelations = relations(devicePushTokens, ({ one }) => ({
  user: one(users, { fields: [devicePushTokens.userId], references: [users.id] }),
  session: one(userSessions, { fields: [devicePushTokens.sessionId], references: [userSessions.id] }),
}));

export const dailyTasksRelations = relations(dailyTasks, ({ one, many }) => ({
  user: one(users, { fields: [dailyTasks.userId], references: [users.id] }),
  project: one(projects, { fields: [dailyTasks.projectId], references: [projects.id] }),
  rolledOverFrom: one(dailyTasks, {
    fields: [dailyTasks.rolledOverFromId],
    references: [dailyTasks.id],
    relationName: 'task_rollover_chain',
  }),
  rolledOverTo: many(dailyTasks, { relationName: 'task_rollover_chain' }),
  focusSessions: many(focusSessions),
}));

export const focusSessionsRelations = relations(focusSessions, ({ one }) => ({
  user: one(users, { fields: [focusSessions.userId], references: [users.id] }),
  task: one(dailyTasks, { fields: [focusSessions.taskId], references: [dailyTasks.id] }),
}));

export const energyCheckInsRelations = relations(energyCheckIns, ({ one }) => ({
  user: one(users, { fields: [energyCheckIns.userId], references: [users.id] }),
}));

export const brainDumpsRelations = relations(brainDumps, ({ one }) => ({
  user: one(users, { fields: [brainDumps.userId], references: [users.id] }),
}));

export const fieldNotesRelations = relations(fieldNotes, ({ one }) => ({
  user: one(users, { fields: [fieldNotes.userId], references: [users.id] }),
  project: one(projects, { fields: [fieldNotes.projectId], references: [projects.id] }),
}));

export const healthLogsRelations = relations(healthLogs, ({ one }) => ({
  user: one(users, { fields: [healthLogs.userId], references: [users.id] }),
}));

export const contextBookmarksRelations = relations(contextBookmarks, ({ one }) => ({
  user: one(users, { fields: [contextBookmarks.userId], references: [users.id] }),
  project: one(projects, { fields: [contextBookmarks.projectId], references: [projects.id] }),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  user: one(users, { fields: [clients.userId], references: [users.id] }),
  invoices: many(invoices),
  projects: many(projects),
  communicationLogs: many(communicationLogs),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  user: one(users, { fields: [invoices.userId], references: [users.id] }),
  client: one(clients, { fields: [invoices.clientId], references: [clients.id] }),
  transactions: many(moneyTransactions),
  paymentEvents: many(paymentEvents),
  stkRequests: many(mpesaStkRequests),
  communicationLogs: many(communicationLogs),
}));

export const mpesaStkRequestsRelations = relations(mpesaStkRequests, ({ one }) => ({
  user: one(users, { fields: [mpesaStkRequests.userId], references: [users.id] }),
  invoice: one(invoices, { fields: [mpesaStkRequests.invoiceId], references: [invoices.id] }),
}));

export const paymentEventsRelations = relations(paymentEvents, ({ one }) => ({
  invoice: one(invoices, { fields: [paymentEvents.invoiceId], references: [invoices.id] }),
}));

export const savingsBucketsRelations = relations(savingsBuckets, ({ one, many }) => ({
  user: one(users, { fields: [savingsBuckets.userId], references: [users.id] }),
  transactions: many(moneyTransactions),
}));

export const moneyTransactionsRelations = relations(moneyTransactions, ({ one, many }) => ({
  user: one(users, { fields: [moneyTransactions.userId], references: [users.id] }),
  invoice: one(invoices, { fields: [moneyTransactions.invoiceId], references: [invoices.id] }),
  savingsBucket: one(savingsBuckets, { fields: [moneyTransactions.savingsBucketId], references: [savingsBuckets.id] }),
  receipts: many(mediaAssets),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, { fields: [subscriptions.userId], references: [users.id] }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  user: one(users, { fields: [projects.userId], references: [users.id] }),
  client: one(clients, { fields: [projects.clientId], references: [clients.id] }),
  boardItems: many(projectBoardItems),
  ventureNotes: many(ventureNotes),
  monitorTargets: many(monitorTargets),
  communicationLogs: many(communicationLogs),
  dailyTasks: many(dailyTasks),
  fieldNotes: many(fieldNotes),
  contextBookmarks: many(contextBookmarks),
  securityChecklistItems: many(securityChecklistItems),
  mediaAssets: many(mediaAssets),
}));

export const projectBoardItemsRelations = relations(projectBoardItems, ({ one, many }) => ({
  project: one(projects, { fields: [projectBoardItems.projectId], references: [projects.id] }),
  mediaAssets: many(mediaAssets),
}));

export const ventureNotesRelations = relations(ventureNotes, ({ one }) => ({
  user: one(users, { fields: [ventureNotes.userId], references: [users.id] }),
  project: one(projects, { fields: [ventureNotes.projectId], references: [projects.id] }),
}));

export const codeSnippetsRelations = relations(codeSnippets, ({ one }) => ({
  user: one(users, { fields: [codeSnippets.userId], references: [users.id] }),
}));

export const monitorTargetsRelations = relations(monitorTargets, ({ one, many }) => ({
  user: one(users, { fields: [monitorTargets.userId], references: [users.id] }),
  project: one(projects, { fields: [monitorTargets.projectId], references: [projects.id] }),
  incidents: many(monitorIncidents),
  checks: many(monitorChecks),
  securityEvents: many(securityEvents),
}));

export const monitorChecksRelations = relations(monitorChecks, ({ one }) => ({
  target: one(monitorTargets, { fields: [monitorChecks.targetId], references: [monitorTargets.id] }),
}));

export const monitorIncidentsRelations = relations(monitorIncidents, ({ one }) => ({
  target: one(monitorTargets, { fields: [monitorIncidents.targetId], references: [monitorTargets.id] }),
}));

export const securityEventsRelations = relations(securityEvents, ({ one }) => ({
  user: one(users, { fields: [securityEvents.userId], references: [users.id] }),
  target: one(monitorTargets, { fields: [securityEvents.targetId], references: [monitorTargets.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const communicationLogsRelations = relations(communicationLogs, ({ one }) => ({
  user: one(users, { fields: [communicationLogs.userId], references: [users.id] }),
  client: one(clients, { fields: [communicationLogs.clientId], references: [clients.id] }),
  project: one(projects, { fields: [communicationLogs.projectId], references: [projects.id] }),
  invoice: one(invoices, { fields: [communicationLogs.invoiceId], references: [invoices.id] }),
}));

export const gearItemsRelations = relations(gearItems, ({ one }) => ({
  user: one(users, { fields: [gearItems.userId], references: [users.id] }),
}));

export const studyTopicsRelations = relations(studyTopics, ({ one, many }) => ({
  user: one(users, { fields: [studyTopics.userId], references: [users.id] }),
  studyItems: many(studyItems),
}));

export const studyItemsRelations = relations(studyItems, ({ one }) => ({
  user: one(users, { fields: [studyItems.userId], references: [users.id] }),
  topic: one(studyTopics, { fields: [studyItems.topicId], references: [studyTopics.id] }),
}));

export const securityChecklistItemsRelations = relations(securityChecklistItems, ({ one }) => ({
  user: one(users, { fields: [securityChecklistItems.userId], references: [users.id] }),
  project: one(projects, { fields: [securityChecklistItems.projectId], references: [projects.id] }),
}));

export const periodicReviewsRelations = relations(periodicReviews, ({ one }) => ({
  user: one(users, { fields: [periodicReviews.userId], references: [users.id] }),
}));

export const milestonesRelations = relations(milestones, ({ one, many }) => ({
  user: one(users, { fields: [milestones.userId], references: [users.id] }),
  mediaAssets: many(mediaAssets),
}));

export const vaultItemsRelations = relations(vaultItems, ({ one }) => ({
  user: one(users, { fields: [vaultItems.userId], references: [users.id] }),
}));

export const offlineSyncQueueRelations = relations(offlineSyncQueue, ({ one }) => ({
  user: one(users, { fields: [offlineSyncQueue.userId], references: [users.id] }),
}));

export const playbookRulesRelations = relations(playbookRules, ({ one }) => ({
  user: one(users, { fields: [playbookRules.userId], references: [users.id] }),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ one }) => ({
  user: one(users, { fields: [mediaAssets.userId], references: [users.id] }),
  project: one(projects, { fields: [mediaAssets.projectId], references: [projects.id] }),
  milestone: one(milestones, { fields: [mediaAssets.milestoneId], references: [milestones.id] }),
  projectBoardItem: one(projectBoardItems, { fields: [mediaAssets.projectBoardItemId], references: [projectBoardItems.id] }),
  moneyTransaction: one(moneyTransactions, { fields: [mediaAssets.moneyTransactionId], references: [moneyTransactions.id] }),
}));

// ============================================================================
// INFERRED TYPES
// ============================================================================

export type TSelectUser = typeof users.$inferSelect;
export type TInsertUser = typeof users.$inferInsert;

export type TSelectUserSettings = typeof userSettings.$inferSelect;
export type TInsertUserSettings = typeof userSettings.$inferInsert;

export type TSelectUserAuthIdentity = typeof userAuthIdentities.$inferSelect;
export type TInsertUserAuthIdentity = typeof userAuthIdentities.$inferInsert;

export type TSelectUserSession = typeof userSessions.$inferSelect;
export type TInsertUserSession = typeof userSessions.$inferInsert;

export type TSelectRefreshToken = typeof refreshTokens.$inferSelect;
export type TInsertRefreshToken = typeof refreshTokens.$inferInsert;

export type TSelectAuthToken = typeof authTokens.$inferSelect;
export type TInsertAuthToken = typeof authTokens.$inferInsert;

export type TSelectLoginChallenge = typeof loginChallenges.$inferSelect;
export type TInsertLoginChallenge = typeof loginChallenges.$inferInsert;

export type TSelectDevicePushToken = typeof devicePushTokens.$inferSelect;
export type TInsertDevicePushToken = typeof devicePushTokens.$inferInsert;

export type TSelectDailyTask = typeof dailyTasks.$inferSelect;
export type TInsertDailyTask = typeof dailyTasks.$inferInsert;

export type TSelectEnergyCheckIn = typeof energyCheckIns.$inferSelect;
export type TInsertEnergyCheckIn = typeof energyCheckIns.$inferInsert;

export type TSelectFocusSession = typeof focusSessions.$inferSelect;
export type TInsertFocusSession = typeof focusSessions.$inferInsert;

export type TSelectBrainDump = typeof brainDumps.$inferSelect;
export type TInsertBrainDump = typeof brainDumps.$inferInsert;

export type TSelectFieldNote = typeof fieldNotes.$inferSelect;
export type TInsertFieldNote = typeof fieldNotes.$inferInsert;

export type TSelectHealthLog = typeof healthLogs.$inferSelect;
export type TInsertHealthLog = typeof healthLogs.$inferInsert;

export type TSelectContextBookmark = typeof contextBookmarks.$inferSelect;
export type TInsertContextBookmark = typeof contextBookmarks.$inferInsert;

export type TSelectClient = typeof clients.$inferSelect;
export type TInsertClient = typeof clients.$inferInsert;

export type TSelectInvoice = typeof invoices.$inferSelect;
export type TInsertInvoice = typeof invoices.$inferInsert;

export type TSelectMpesaStkRequest = typeof mpesaStkRequests.$inferSelect;
export type TInsertMpesaStkRequest = typeof mpesaStkRequests.$inferInsert;

export type TSelectPaymentEvent = typeof paymentEvents.$inferSelect;
export type TInsertPaymentEvent = typeof paymentEvents.$inferInsert;

export type TSelectSavingsBucket = typeof savingsBuckets.$inferSelect;
export type TInsertSavingsBucket = typeof savingsBuckets.$inferInsert;

export type TSelectMoneyTransaction = typeof moneyTransactions.$inferSelect;
export type TInsertMoneyTransaction = typeof moneyTransactions.$inferInsert;

export type TSelectSubscription = typeof subscriptions.$inferSelect;
export type TInsertSubscription = typeof subscriptions.$inferInsert;

export type TSelectProject = typeof projects.$inferSelect;
export type TInsertProject = typeof projects.$inferInsert;

export type TSelectProjectBoardItem = typeof projectBoardItems.$inferSelect;
export type TInsertProjectBoardItem = typeof projectBoardItems.$inferInsert;

export type TSelectVentureNote = typeof ventureNotes.$inferSelect;
export type TInsertVentureNote = typeof ventureNotes.$inferInsert;

export type TSelectCodeSnippet = typeof codeSnippets.$inferSelect;
export type TInsertCodeSnippet = typeof codeSnippets.$inferInsert;

export type TSelectMonitorTarget = typeof monitorTargets.$inferSelect;
export type TInsertMonitorTarget = typeof monitorTargets.$inferInsert;

export type TSelectMonitorCheck = typeof monitorChecks.$inferSelect;
export type TInsertMonitorCheck = typeof monitorChecks.$inferInsert;

export type TSelectMonitorIncident = typeof monitorIncidents.$inferSelect;
export type TInsertMonitorIncident = typeof monitorIncidents.$inferInsert;

export type TSelectSecurityEvent = typeof securityEvents.$inferSelect;
export type TInsertSecurityEvent = typeof securityEvents.$inferInsert;

export type TSelectNotification = typeof notifications.$inferSelect;
export type TInsertNotification = typeof notifications.$inferInsert;

export type TSelectCommunicationLog = typeof communicationLogs.$inferSelect;
export type TInsertCommunicationLog = typeof communicationLogs.$inferInsert;

export type TSelectGearItem = typeof gearItems.$inferSelect;
export type TInsertGearItem = typeof gearItems.$inferInsert;

export type TSelectStudyTopic = typeof studyTopics.$inferSelect;
export type TInsertStudyTopic = typeof studyTopics.$inferInsert;

export type TSelectStudyItem = typeof studyItems.$inferSelect;
export type TInsertStudyItem = typeof studyItems.$inferInsert;

export type TSelectSecurityChecklistItem = typeof securityChecklistItems.$inferSelect;
export type TInsertSecurityChecklistItem = typeof securityChecklistItems.$inferInsert;

export type TSelectPeriodicReview = typeof periodicReviews.$inferSelect;
export type TInsertPeriodicReview = typeof periodicReviews.$inferInsert;

export type TSelectMilestone = typeof milestones.$inferSelect;
export type TInsertMilestone = typeof milestones.$inferInsert;

export type TSelectVaultItem = typeof vaultItems.$inferSelect;
export type TInsertVaultItem = typeof vaultItems.$inferInsert;

export type TSelectOfflineSyncQueue = typeof offlineSyncQueue.$inferSelect;
export type TInsertOfflineSyncQueue = typeof offlineSyncQueue.$inferInsert;

export type TSelectPlaybookRule = typeof playbookRules.$inferSelect;
export type TInsertPlaybookRule = typeof playbookRules.$inferInsert;

export type TSelectMediaAsset = typeof mediaAssets.$inferSelect;
export type TInsertMediaAsset = typeof mediaAssets.$inferInsert;


export type TSelectPlaybookGoal = typeof playbookGoals.$inferSelect;
export type TInsertPlaybookGoal = typeof playbookGoals.$inferInsert;