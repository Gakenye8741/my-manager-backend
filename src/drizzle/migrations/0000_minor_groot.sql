CREATE TYPE "public"."alert_channel" AS ENUM('telegram', 'email', 'both');--> statement-breakpoint
CREATE TYPE "public"."auth_provider" AS ENUM('clerk', 'local');--> statement-breakpoint
CREATE TYPE "public"."auth_token_purpose" AS ENUM('password_reset', 'email_verification');--> statement-breakpoint
CREATE TYPE "public"."billing_cycle" AS ENUM('monthly', 'quarterly', 'yearly', 'one_time');--> statement-breakpoint
CREATE TYPE "public"."board_column" AS ENUM('backlog', 'in_progress', 'testing', 'done');--> statement-breakpoint
CREATE TYPE "public"."brain_dump_conversion" AS ENUM('task', 'board_item', 'milestone', 'snippet', 'note');--> statement-breakpoint
CREATE TYPE "public"."comm_channel" AS ENUM('whatsapp', 'email', 'call', 'sms', 'telegram');--> statement-breakpoint
CREATE TYPE "public"."energy_level" AS ENUM('high', 'normal', 'tired');--> statement-breakpoint
CREATE TYPE "public"."gear_category" AS ENUM('laptop', 'phone', 'router', 'tool', 'other');--> statement-breakpoint
CREATE TYPE "public"."gear_status" AS ENUM('healthy', 'needs_service', 'repairing', 'retired', 'wishlist');--> statement-breakpoint
CREATE TYPE "public"."health_status" AS ENUM('up', 'degraded', 'down', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."income_source" AS ENUM('salary', 'freelance', 'product', 'other');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'sent', 'paid', 'overdue', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."login_challenge_status" AS ENUM('pending', 'approved', 'denied', 'expired');--> statement-breakpoint
CREATE TYPE "public"."media_album_type" AS ENUM('personal', 'project', 'field_work', 'receipt', 'milestone');--> statement-breakpoint
CREATE TYPE "public"."monitor_target_type" AS ENUM('website', 'api', 'vps_node', 'pm2_process', 'ssl_cert');--> statement-breakpoint
CREATE TYPE "public"."notification_category" AS ENUM('monitor_down', 'monitor_recovery', 'ssl_expiry', 'renewal', 'followup', 'burnout_warning', 'backup_check', 'login_challenge', 'security_event', 'document_expiry');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('pending', 'sent', 'failed', 'suppressed');--> statement-breakpoint
CREATE TYPE "public"."offline_operation" AS ENUM('create', 'update', 'delete');--> statement-breakpoint
CREATE TYPE "public"."payment_gateway" AS ENUM('mpesa_daraja', 'paystack', 'stripe', 'cash', 'bank');--> statement-breakpoint
CREATE TYPE "public"."playbook_goal_horizon" AS ENUM('one_year', 'five_year');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('active', 'frozen', 'maintenance', 'shipped', 'archived');--> statement-breakpoint
CREATE TYPE "public"."push_platform" AS ENUM('ios', 'android', 'web');--> statement-breakpoint
CREATE TYPE "public"."review_period" AS ENUM('weekly', 'monthly');--> statement-breakpoint
CREATE TYPE "public"."rule_category" AS ENUM('freelance_pricing', 'client_red_flag', 'engineering_standard', 'life_goal');--> statement-breakpoint
CREATE TYPE "public"."security_event_type" AS ENUM('ssh_failed_login', 'ssh_invalid_user', 'ssh_login_success', 'other');--> statement-breakpoint
CREATE TYPE "public"."shift_mode" AS ENUM('day', 'night');--> statement-breakpoint
CREATE TYPE "public"."stk_request_status" AS ENUM('pending', 'success', 'failed', 'cancelled', 'timeout');--> statement-breakpoint
CREATE TYPE "public"."study_format" AS ENUM('course', 'book', 'lab', 'video', 'article');--> statement-breakpoint
CREATE TYPE "public"."study_status" AS ENUM('planned', 'in_progress', 'completed', 'paused');--> statement-breakpoint
CREATE TYPE "public"."task_priority" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('todo', 'in_progress', 'blocked', 'done', 'rolled_over');--> statement-breakpoint
CREATE TYPE "public"."transaction_type" AS ENUM('income', 'expense', 'transfer');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'member', 'admin');--> statement-breakpoint
CREATE TYPE "public"."vault_item_type" AS ENUM('id_scan', 'certificate', 'degree', 'env_backup', 'ssh_key', 'credential', 'other');--> statement-breakpoint
CREATE TYPE "public"."venture_note_kind" AS ENUM('brand_asset', 'registration_step', 'milestone', 'strategy', 'other');--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "auth_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brain_dumps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"content" text NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"is_processed" boolean DEFAULT false NOT NULL,
	"converted_to_type" "brain_dump_conversion",
	"converted_to_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"email" text,
	"phone" text,
	"currency" text DEFAULT 'KES' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "code_snippets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"language_or_shell" text NOT NULL,
	"command_or_code" text NOT NULL,
	"explanation" text,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "communication_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" uuid,
	"project_id" uuid,
	"invoice_id" uuid,
	"channel" "comm_channel" DEFAULT 'whatsapp' NOT NULL,
	"summary" text NOT NULL,
	"agreed_scope_or_decision" text,
	"follow_up_date" date,
	"follow_up_completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "context_bookmarks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"context_label" text NOT NULL,
	"last_file_or_area" text,
	"last_stop_summary" text NOT NULL,
	"next_resume_command" text,
	"blocker_note" text,
	"metadata" jsonb,
	"is_resolved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "daily_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"rolled_over_from_id" uuid,
	"title" text NOT NULL,
	"notes" text,
	"shift_mode" "shift_mode" DEFAULT 'night' NOT NULL,
	"priority" "task_priority" DEFAULT 'medium' NOT NULL,
	"status" "task_status" DEFAULT 'todo' NOT NULL,
	"is_heavy_task" boolean DEFAULT true NOT NULL,
	"is_rule_of_three" boolean DEFAULT false NOT NULL,
	"rule_of_three_order" integer,
	"scheduled_date" date NOT NULL,
	"estimated_minutes" integer DEFAULT 45,
	"actual_minutes" integer DEFAULT 0,
	"rollover_reason" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "daily_tasks_rule3_order_range" CHECK (rule_of_three_order IS NULL OR rule_of_three_order BETWEEN 1 AND 3)
);
--> statement-breakpoint
CREATE TABLE "device_push_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"device_id" text NOT NULL,
	"platform" "push_platform" NOT NULL,
	"expo_push_token" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_push_tokens_expo_push_token_unique" UNIQUE("expo_push_token")
);
--> statement-breakpoint
CREATE TABLE "energy_check_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"check_in_date" date NOT NULL,
	"shift_mode" "shift_mode" DEFAULT 'day' NOT NULL,
	"energy_level" "energy_level" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "field_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"title" text,
	"body" text NOT NULL,
	"note_date" date NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "focus_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"task_id" uuid,
	"focus_minutes" integer DEFAULT 45 NOT NULL,
	"break_minutes" integer DEFAULT 10 NOT NULL,
	"completed_full_cycle" boolean DEFAULT false NOT NULL,
	"summary_note" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "gear_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" "gear_category" NOT NULL,
	"specs_or_model" text,
	"status" "gear_status" DEFAULT 'healthy' NOT NULL,
	"maintenance_notes" text,
	"last_backup_verified_at" timestamp with time zone,
	"next_backup_check_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"log_date" date NOT NULL,
	"sleep_hours" real,
	"burnout_warning_triggered" boolean DEFAULT false NOT NULL,
	"water_glasses" integer DEFAULT 0 NOT NULL,
	"meals_logged" integer DEFAULT 0 NOT NULL,
	"worked_out" boolean DEFAULT false NOT NULL,
	"workout_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "health_logs_sleep_range" CHECK (sleep_hours IS NULL OR (sleep_hours >= 0 AND sleep_hours <= 24))
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"invoice_number" text NOT NULL,
	"title" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"amount_paid" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"currency" text DEFAULT 'KES' NOT NULL,
	"status" "invoice_status" DEFAULT 'draft' NOT NULL,
	"gateway" "payment_gateway" DEFAULT 'mpesa_daraja',
	"payment_reference" text,
	"issued_date" date NOT NULL,
	"due_date" date NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_amount_positive" CHECK (amount > 0),
	CONSTRAINT "invoices_paid_within_amount" CHECK (amount_paid >= 0 AND amount_paid <= amount),
	CONSTRAINT "invoices_due_after_issue" CHECK (due_date >= issued_date)
);
--> statement-breakpoint
CREATE TABLE "login_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"notified_session_id" uuid,
	"target_device_id" text NOT NULL,
	"target_device_name" text,
	"target_app" text DEFAULT 'other_app' NOT NULL,
	"ip_address" text,
	"otp_code_hash" text NOT NULL,
	"status" "login_challenge_status" DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"default_device_notified_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"approved_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"milestone_id" uuid,
	"project_board_item_id" uuid,
	"money_transaction_id" uuid,
	"album_type" "media_album_type" DEFAULT 'personal' NOT NULL,
	"title" text,
	"caption" text,
	"cloudinary_public_id" text NOT NULL,
	"secure_url" text,
	"mime_type" text DEFAULT 'image/jpeg' NOT NULL,
	"file_size_bytes" integer,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_assets_cloudinary_public_id_unique" UNIQUE("cloudinary_public_id")
);
--> statement-breakpoint
CREATE TABLE "milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"domain" text DEFAULT 'career' NOT NULL,
	"description" text,
	"achieved_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "money_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"invoice_id" uuid,
	"savings_bucket_id" uuid,
	"type" "transaction_type" NOT NULL,
	"income_source" "income_source",
	"category_label" text NOT NULL,
	"description" text,
	"amount" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'KES' NOT NULL,
	"gateway" "payment_gateway",
	"external_ref" text,
	"transaction_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "money_tx_amount_positive" CHECK (amount > 0),
	CONSTRAINT "money_tx_income_source_only_income" CHECK (type = 'income' OR income_source IS NULL)
);
--> statement-breakpoint
CREATE TABLE "monitor_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_id" uuid NOT NULL,
	"status" "health_status" NOT NULL,
	"http_status_code" integer,
	"response_ms" integer,
	"error_message" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_id" uuid NOT NULL,
	"status" "health_status" NOT NULL,
	"summary" text NOT NULL,
	"raw_log" text,
	"alert_sent" boolean DEFAULT false NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "monitor_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"name" text NOT NULL,
	"target_type" "monitor_target_type" NOT NULL,
	"endpoint_or_host" text NOT NULL,
	"http_method" text DEFAULT 'GET' NOT NULL,
	"expected_status_code" integer DEFAULT 200 NOT NULL,
	"timeout_seconds" integer DEFAULT 10 NOT NULL,
	"check_interval_seconds" integer DEFAULT 300 NOT NULL,
	"failure_threshold" integer DEFAULT 3 NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"alert_channel" "alert_channel" DEFAULT 'both' NOT NULL,
	"current_status" "health_status" DEFAULT 'unknown' NOT NULL,
	"last_response_ms" integer,
	"ssl_expires_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_targets_interval_min" CHECK (check_interval_seconds >= 30),
	CONSTRAINT "monitor_targets_threshold_min" CHECK (failure_threshold >= 1)
);
--> statement-breakpoint
CREATE TABLE "mpesa_stk_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"merchant_request_id" text NOT NULL,
	"checkout_request_id" text NOT NULL,
	"phone_number" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"status" "stk_request_status" DEFAULT 'pending' NOT NULL,
	"result_code" integer,
	"result_desc" text,
	"mpesa_receipt_number" text,
	"raw_callback" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "mpesa_stk_amount_positive" CHECK (amount > 0)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"channel" "alert_channel" NOT NULL,
	"category" "notification_category" NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"dedupe_key" text,
	"title" text NOT NULL,
	"body" text,
	"status" "notification_status" DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offline_sync_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_mutation_id" text NOT NULL,
	"device_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"operation" "offline_operation" NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	"apply_error" text,
	CONSTRAINT "offline_sync_queue_client_mutation_id_unique" UNIQUE("client_mutation_id")
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "payment_gateway" NOT NULL,
	"provider_event_id" text NOT NULL,
	"invoice_id" uuid,
	"amount" numeric(12, 2),
	"currency" text,
	"raw_payload" jsonb NOT NULL,
	"signature_valid" boolean DEFAULT false NOT NULL,
	"processed_at" timestamp with time zone,
	"processing_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "periodic_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"period_type" "review_period" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"tasks_completed" integer DEFAULT 0 NOT NULL,
	"tasks_deferred" integer DEFAULT 0 NOT NULL,
	"total_focus_minutes" integer DEFAULT 0 NOT NULL,
	"income_total" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"expense_total" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"highlights" text,
	"lessons_learned" text,
	"next_period_focus" text,
	"primary_theme" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "periodic_reviews_period_order" CHECK (period_end >= period_start)
);
--> statement-breakpoint
CREATE TABLE "playbook_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"horizon" "playbook_goal_horizon" NOT NULL,
	"title" text NOT NULL,
	"is_done" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "playbook_goals_sort_order_nonneg" CHECK (sort_order >= 0)
);
--> statement-breakpoint
CREATE TABLE "playbook_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category" "rule_category" NOT NULL,
	"title" text NOT NULL,
	"rule_body" text NOT NULL,
	"is_pinned" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_board_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"details" text,
	"column" "board_column" DEFAULT 'backlog' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"status" "project_status" DEFAULT 'active' NOT NULL,
	"frozen_until" date,
	"is_venture_vault" boolean DEFAULT false NOT NULL,
	"repo_url" text,
	"live_url" text,
	"tech_stack" text[] DEFAULT '{}' NOT NULL,
	"next_three_actions" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_frozen_until_needs_status" CHECK (frozen_until IS NULL OR status = 'frozen')
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"replaced_by_token_id" uuid,
	"ip_address" text,
	"user_agent" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text
);
--> statement-breakpoint
CREATE TABLE "savings_buckets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"target_amount" numeric(12, 2) NOT NULL,
	"current_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"currency" text DEFAULT 'KES' NOT NULL,
	"target_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "savings_target_positive" CHECK (target_amount > 0),
	CONSTRAINT "savings_current_nonnegative" CHECK (current_amount >= 0)
);
--> statement-breakpoint
CREATE TABLE "security_checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"category" text DEFAULT 'general' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"is_done" boolean DEFAULT false NOT NULL,
	"last_verified_at" timestamp with time zone,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"target_id" uuid,
	"event_type" "security_event_type" NOT NULL,
	"source_ip" text,
	"username" text,
	"hostname" text,
	"attempt_count" integer DEFAULT 1 NOT NULL,
	"raw_log" text,
	"alert_sent" boolean DEFAULT false NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "study_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid,
	"subject_label" text NOT NULL,
	"format_type" "study_format" DEFAULT 'course' NOT NULL,
	"title" text NOT NULL,
	"status" "study_status" DEFAULT 'in_progress' NOT NULL,
	"progress_percent" integer DEFAULT 0 NOT NULL,
	"current_module_or_page" text,
	"notes" text,
	"key_takeaways" text,
	"practical_application" text,
	"next_study_action" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "study_items_progress_range" CHECK (progress_percent BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "study_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"color_hex" text DEFAULT '#C9A24D',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"provider" text,
	"amount" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'KES' NOT NULL,
	"billing_cycle" "billing_cycle" DEFAULT 'monthly' NOT NULL,
	"next_renewal_date" date NOT NULL,
	"alert_days_before" integer DEFAULT 3 NOT NULL,
	"last_alert_sent_at" timestamp with time zone,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_amount_nonnegative" CHECK (amount >= 0),
	CONSTRAINT "subscriptions_alert_days_range" CHECK (alert_days_before BETWEEN 0 AND 60)
);
--> statement-breakpoint
CREATE TABLE "user_auth_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "auth_provider" NOT NULL,
	"provider_user_id" text NOT NULL,
	"email" text,
	"email_verified_at" timestamp with time zone,
	"password_hash" text,
	"last_used_at" timestamp with time zone,
	"is_primary" boolean DEFAULT false NOT NULL,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_identities_password_presence" CHECK ((provider = 'local' AND password_hash IS NOT NULL) OR (provider = 'clerk' AND password_hash IS NULL))
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"clerk_session_id" text,
	"device_id" text NOT NULL,
	"device_name" text,
	"client_app" text DEFAULT 'mobile' NOT NULL,
	"is_default_device" boolean DEFAULT false NOT NULL,
	"device_info" text,
	"ip_address" text,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"telegram_chat_id" text,
	"notification_email" text,
	"quiet_hours_start" time,
	"quiet_hours_end" time,
	"hydration_reminder_times" text[] DEFAULT '{}' NOT NULL,
	"meal_reminder_times" text[] DEFAULT '{}' NOT NULL,
	"sleep_warning_threshold_hours" real DEFAULT 6 NOT NULL,
	"sleep_warning_consecutive_nights" integer DEFAULT 2 NOT NULL,
	"vault_pin_hash" text,
	"vault_pin_failed_attempts" integer DEFAULT 0 NOT NULL,
	"vault_locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"role" "user_role" DEFAULT 'member' NOT NULL,
	"max_concurrent_sessions" integer DEFAULT 2 NOT NULL,
	"timezone" text DEFAULT 'Africa/Nairobi' NOT NULL,
	"preferred_currency" text DEFAULT 'KES' NOT NULL,
	"default_pomodoro_minutes" integer DEFAULT 45 NOT NULL,
	"default_break_minutes" integer DEFAULT 10 NOT NULL,
	"daily_rule_of_three_limit" integer DEFAULT 3 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_rule3_limit_range" CHECK (daily_rule_of_three_limit BETWEEN 1 AND 3),
	CONSTRAINT "users_max_sessions_positive" CHECK (max_concurrent_sessions >= 1)
);
--> statement-breakpoint
CREATE TABLE "vault_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"label" text NOT NULL,
	"item_type" "vault_item_type" NOT NULL,
	"encrypted_payload" text NOT NULL,
	"encryption_iv" text NOT NULL,
	"auth_tag" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"algorithm" text DEFAULT 'aes-256-gcm' NOT NULL,
	"storage_url_or_ref" text,
	"expires_at" date,
	"requires_secondary_lock" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "venture_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"kind" "venture_note_kind" DEFAULT 'strategy' NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"is_done" boolean DEFAULT false NOT NULL,
	"due_date" date,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brain_dumps" ADD CONSTRAINT "brain_dumps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_snippets" ADD CONSTRAINT "code_snippets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_logs" ADD CONSTRAINT "communication_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_logs" ADD CONSTRAINT "communication_logs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_logs" ADD CONSTRAINT "communication_logs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_logs" ADD CONSTRAINT "communication_logs_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_bookmarks" ADD CONSTRAINT "context_bookmarks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_bookmarks" ADD CONSTRAINT "context_bookmarks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_tasks" ADD CONSTRAINT "daily_tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_tasks" ADD CONSTRAINT "daily_tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_tasks" ADD CONSTRAINT "daily_tasks_rolled_over_from_id_daily_tasks_id_fk" FOREIGN KEY ("rolled_over_from_id") REFERENCES "public"."daily_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_push_tokens" ADD CONSTRAINT "device_push_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_push_tokens" ADD CONSTRAINT "device_push_tokens_session_id_user_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."user_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "energy_check_ins" ADD CONSTRAINT "energy_check_ins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_notes" ADD CONSTRAINT "field_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_notes" ADD CONSTRAINT "field_notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_task_id_daily_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."daily_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gear_items" ADD CONSTRAINT "gear_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_logs" ADD CONSTRAINT "health_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_challenges" ADD CONSTRAINT "login_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_challenges" ADD CONSTRAINT "login_challenges_notified_session_id_user_sessions_id_fk" FOREIGN KEY ("notified_session_id") REFERENCES "public"."user_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_milestone_id_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."milestones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_project_board_item_id_project_board_items_id_fk" FOREIGN KEY ("project_board_item_id") REFERENCES "public"."project_board_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_money_transaction_id_money_transactions_id_fk" FOREIGN KEY ("money_transaction_id") REFERENCES "public"."money_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_transactions" ADD CONSTRAINT "money_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_transactions" ADD CONSTRAINT "money_transactions_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_transactions" ADD CONSTRAINT "money_transactions_savings_bucket_id_savings_buckets_id_fk" FOREIGN KEY ("savings_bucket_id") REFERENCES "public"."savings_buckets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_checks" ADD CONSTRAINT "monitor_checks_target_id_monitor_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."monitor_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_incidents" ADD CONSTRAINT "monitor_incidents_target_id_monitor_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."monitor_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_targets" ADD CONSTRAINT "monitor_targets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_targets" ADD CONSTRAINT "monitor_targets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mpesa_stk_requests" ADD CONSTRAINT "mpesa_stk_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mpesa_stk_requests" ADD CONSTRAINT "mpesa_stk_requests_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_sync_queue" ADD CONSTRAINT "offline_sync_queue_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "periodic_reviews" ADD CONSTRAINT "periodic_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbook_goals" ADD CONSTRAINT "playbook_goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbook_rules" ADD CONSTRAINT "playbook_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_board_items" ADD CONSTRAINT "project_board_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_session_id_user_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."user_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_token_id_refresh_tokens_id_fk" FOREIGN KEY ("replaced_by_token_id") REFERENCES "public"."refresh_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_buckets" ADD CONSTRAINT "savings_buckets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_checklist_items" ADD CONSTRAINT "security_checklist_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_checklist_items" ADD CONSTRAINT "security_checklist_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_target_id_monitor_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."monitor_targets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_items" ADD CONSTRAINT "study_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_items" ADD CONSTRAINT "study_items_topic_id_study_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."study_topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_topics" ADD CONSTRAINT "study_topics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_auth_identities" ADD CONSTRAINT "user_auth_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_items" ADD CONSTRAINT "vault_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venture_notes" ADD CONSTRAINT "venture_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venture_notes" ADD CONSTRAINT "venture_notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_tokens_hash_idx" ON "auth_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_tokens_user_purpose_idx" ON "auth_tokens" USING btree ("user_id","purpose","consumed_at");--> statement-breakpoint
CREATE INDEX "auth_tokens_expires_idx" ON "auth_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "brain_dumps_user_processed_idx" ON "brain_dumps" USING btree ("user_id","is_processed");--> statement-breakpoint
CREATE INDEX "brain_dumps_sync_idx" ON "brain_dumps" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "clients_user_idx" ON "clients" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "code_snippets_user_idx" ON "code_snippets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "code_snippets_tags_gin" ON "code_snippets" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "code_snippets_fts_idx" ON "code_snippets" USING gin (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(command_or_code, '') || ' ' || coalesce(explanation, '')));--> statement-breakpoint
CREATE INDEX "comm_logs_user_followup_idx" ON "communication_logs" USING btree ("user_id","follow_up_date","follow_up_completed");--> statement-breakpoint
CREATE INDEX "comm_logs_client_idx" ON "communication_logs" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "comm_logs_project_idx" ON "communication_logs" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "context_bookmarks_user_resolved_idx" ON "context_bookmarks" USING btree ("user_id","is_resolved");--> statement-breakpoint
CREATE INDEX "context_bookmarks_project_idx" ON "context_bookmarks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "context_bookmarks_sync_idx" ON "context_bookmarks" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "daily_tasks_user_date_idx" ON "daily_tasks" USING btree ("user_id","scheduled_date");--> statement-breakpoint
CREATE INDEX "daily_tasks_user_rule3_idx" ON "daily_tasks" USING btree ("user_id","scheduled_date","is_rule_of_three");--> statement-breakpoint
CREATE INDEX "daily_tasks_project_idx" ON "daily_tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "daily_tasks_sync_idx" ON "daily_tasks" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_tasks_rule3_slot_idx" ON "daily_tasks" USING btree ("user_id","scheduled_date","rule_of_three_order") WHERE is_rule_of_three = true AND rule_of_three_order IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "device_push_user_device_idx" ON "device_push_tokens" USING btree ("user_id","device_id");--> statement-breakpoint
CREATE INDEX "device_push_user_active_idx" ON "device_push_tokens" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "energy_check_ins_user_date_idx" ON "energy_check_ins" USING btree ("user_id","check_in_date") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "energy_check_ins_sync_idx" ON "energy_check_ins" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "field_notes_user_date_idx" ON "field_notes" USING btree ("user_id","note_date");--> statement-breakpoint
CREATE INDEX "field_notes_project_idx" ON "field_notes" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "field_notes_sync_idx" ON "field_notes" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "field_notes_tags_gin" ON "field_notes" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "focus_sessions_user_started_idx" ON "focus_sessions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "focus_sessions_task_idx" ON "focus_sessions" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "focus_sessions_sync_idx" ON "focus_sessions" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "gear_items_backup_due_idx" ON "gear_items" USING btree ("user_id","next_backup_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX "health_logs_user_date_idx" ON "health_logs" USING btree ("user_id","log_date") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "health_logs_sync_idx" ON "health_logs" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_user_number_idx" ON "invoices" USING btree ("user_id","invoice_number");--> statement-breakpoint
CREATE INDEX "invoices_user_status_idx" ON "invoices" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "invoices_status_due_idx" ON "invoices" USING btree ("status","due_date");--> statement-breakpoint
CREATE INDEX "invoices_client_idx" ON "invoices" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "login_challenges_user_status_idx" ON "login_challenges" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "login_challenges_expires_idx" ON "login_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "media_assets_user_album_idx" ON "media_assets" USING btree ("user_id","album_type");--> statement-breakpoint
CREATE INDEX "media_assets_project_idx" ON "media_assets" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "media_assets_board_item_idx" ON "media_assets" USING btree ("project_board_item_id");--> statement-breakpoint
CREATE INDEX "media_assets_milestone_idx" ON "media_assets" USING btree ("milestone_id");--> statement-breakpoint
CREATE INDEX "media_assets_money_tx_idx" ON "media_assets" USING btree ("money_transaction_id");--> statement-breakpoint
CREATE INDEX "media_assets_sync_idx" ON "media_assets" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "media_assets_tags_gin" ON "media_assets" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "milestones_user_date_idx" ON "milestones" USING btree ("user_id","achieved_date");--> statement-breakpoint
CREATE INDEX "money_tx_user_date_idx" ON "money_transactions" USING btree ("user_id","transaction_date");--> statement-breakpoint
CREATE INDEX "money_tx_user_type_idx" ON "money_transactions" USING btree ("user_id","type");--> statement-breakpoint
CREATE INDEX "money_tx_invoice_idx" ON "money_transactions" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "money_tx_bucket_idx" ON "money_transactions" USING btree ("savings_bucket_id");--> statement-breakpoint
CREATE UNIQUE INDEX "money_tx_gateway_ref_idx" ON "money_transactions" USING btree ("gateway","external_ref") WHERE external_ref IS NOT NULL AND gateway IS NOT NULL;--> statement-breakpoint
CREATE INDEX "monitor_checks_target_checked_idx" ON "monitor_checks" USING btree ("target_id","checked_at");--> statement-breakpoint
CREATE INDEX "monitor_incidents_target_detected_idx" ON "monitor_incidents" USING btree ("target_id","detected_at");--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_incidents_one_open_idx" ON "monitor_incidents" USING btree ("target_id") WHERE resolved_at IS NULL;--> statement-breakpoint
CREATE INDEX "monitor_targets_poll_idx" ON "monitor_targets" USING btree ("is_active","last_checked_at");--> statement-breakpoint
CREATE INDEX "monitor_targets_project_idx" ON "monitor_targets" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mpesa_stk_checkout_idx" ON "mpesa_stk_requests" USING btree ("checkout_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mpesa_stk_receipt_idx" ON "mpesa_stk_requests" USING btree ("mpesa_receipt_number") WHERE mpesa_receipt_number IS NOT NULL;--> statement-breakpoint
CREATE INDEX "mpesa_stk_invoice_idx" ON "mpesa_stk_requests" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "mpesa_stk_status_idx" ON "mpesa_stk_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "notifications_dedupe_idx" ON "notifications" USING btree ("user_id","category","entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_status_idx" ON "notifications" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_key_idx" ON "notifications" USING btree ("user_id","dedupe_key") WHERE dedupe_key IS NOT NULL;--> statement-breakpoint
CREATE INDEX "offline_sync_user_device_idx" ON "offline_sync_queue" USING btree ("user_id","device_id");--> statement-breakpoint
CREATE INDEX "offline_sync_pending_idx" ON "offline_sync_queue" USING btree ("user_id","applied_at");--> statement-breakpoint
CREATE INDEX "offline_sync_entity_idx" ON "offline_sync_queue" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_provider_event_idx" ON "payment_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "payment_events_invoice_idx" ON "payment_events" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "periodic_reviews_user_period_idx" ON "periodic_reviews" USING btree ("user_id","period_type","period_start");--> statement-breakpoint
CREATE INDEX "playbook_goals_user_horizon_idx" ON "playbook_goals" USING btree ("user_id","horizon");--> statement-breakpoint
CREATE INDEX "playbook_goals_user_sort_idx" ON "playbook_goals" USING btree ("user_id","horizon","sort_order");--> statement-breakpoint
CREATE INDEX "playbook_rules_user_category_idx" ON "playbook_rules" USING btree ("user_id","category");--> statement-breakpoint
CREATE INDEX "project_board_items_project_col_idx" ON "project_board_items" USING btree ("project_id","column");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_user_slug_idx" ON "projects" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX "projects_user_status_idx" ON "projects" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "projects_client_idx" ON "projects" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_tokens_hash_idx" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_idx" ON "refresh_tokens" USING btree ("user_id","revoked_at");--> statement-breakpoint
CREATE INDEX "refresh_tokens_family_idx" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_session_idx" ON "refresh_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "savings_buckets_user_idx" ON "savings_buckets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sec_checklist_user_project_idx" ON "security_checklist_items" USING btree ("user_id","project_id");--> statement-breakpoint
CREATE INDEX "sec_checklist_user_done_idx" ON "security_checklist_items" USING btree ("user_id","is_done");--> statement-breakpoint
CREATE INDEX "security_events_user_occurred_idx" ON "security_events" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE INDEX "security_events_ip_idx" ON "security_events" USING btree ("source_ip","occurred_at");--> statement-breakpoint
CREATE INDEX "security_events_type_idx" ON "security_events" USING btree ("event_type","occurred_at");--> statement-breakpoint
CREATE INDEX "study_items_user_topic_idx" ON "study_items" USING btree ("user_id","topic_id");--> statement-breakpoint
CREATE INDEX "study_items_user_subject_idx" ON "study_items" USING btree ("user_id","subject_label");--> statement-breakpoint
CREATE INDEX "study_topics_user_idx" ON "study_topics" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "subscriptions_renewal_job_idx" ON "subscriptions" USING btree ("is_active","next_renewal_date");--> statement-breakpoint
CREATE INDEX "subscriptions_user_idx" ON "subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_identities_provider_uid_idx" ON "user_auth_identities" USING btree ("provider","provider_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_identities_user_provider_idx" ON "user_auth_identities" USING btree ("user_id","provider");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_identities_one_primary_idx" ON "user_auth_identities" USING btree ("user_id") WHERE is_primary = true;--> statement-breakpoint
CREATE INDEX "auth_identities_email_idx" ON "user_auth_identities" USING btree ("email");--> statement-breakpoint
CREATE INDEX "user_sessions_user_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_sessions_user_active_idx" ON "user_sessions" USING btree ("user_id","revoked_at","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_sessions_clerk_idx" ON "user_sessions" USING btree ("clerk_session_id") WHERE clerk_session_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_sessions_user_device_live_idx" ON "user_sessions" USING btree ("user_id","device_id") WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_sessions_one_default_idx" ON "user_sessions" USING btree ("user_id") WHERE is_default_device = true AND revoked_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_owner_idx" ON "users" USING btree ("role") WHERE role = 'owner';--> statement-breakpoint
CREATE INDEX "vault_items_user_type_idx" ON "vault_items" USING btree ("user_id","item_type");--> statement-breakpoint
CREATE INDEX "vault_items_expiry_idx" ON "vault_items" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "venture_notes_user_kind_idx" ON "venture_notes" USING btree ("user_id","kind");--> statement-breakpoint
CREATE INDEX "venture_notes_project_idx" ON "venture_notes" USING btree ("project_id");