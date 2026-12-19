export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
}

export type GroupStatus = "ACTIVE" | "INACTIVE";
export type TargetKind = "GROUP" | "PAGE";

export interface Group {
  id: string;
  name: string;
  url: string;
  normalized_url: string;
  description: string | null;
  notes: string | null;
  categories: string[];
  status: GroupStatus;
  target_kind: TargetKind;
  external_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface GroupPage {
  items: Group[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export type PostStatus = "DRAFT" | "READY" | "ARCHIVED";
export type ContentType = "TEXT" | "TEXT_IMAGE" | "TEXT_MULTI_IMAGE";

export interface MediaAsset {
  id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  checksum: string;
  created_at: string;
}

export interface Post {
  id: string;
  title: string;
  content: string;
  content_type: ContentType;
  status: PostStatus;
  media: MediaAsset[];
  created_at: string;
  updated_at: string;
}

export interface PostPage {
  items: Post[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export type TargetStatus =
  | "PENDING"
  | "SCHEDULED"
  | "PROCESSING"
  | "PUBLISHED"
  | "FAILED"
  | "CANCELLED"
  | "REQUIRES_ACTION"
  | "UNKNOWN";

export type CampaignStatus =
  | "SCHEDULED"
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "CANCELLED";

export interface Target {
  id: string;
  group_id: string;
  status: TargetStatus;
  scheduled_at: string;
  completed_at: string | null;
  attempt_count: number;
  last_error: string | null;
  group_snapshot: { name?: string; url?: string; target_kind?: string };
  created_at: string;
}

export interface TargetDetail extends Target {
  campaign_id: string;
  campaign_name: string;
  post_id: string;
  idempotency_key: string;
}

export interface CampaignProgress {
  total: number;
  published: number;
  failed: number;
  cancelled: number;
  unknown: number;
  requires_action: number;
  processing: number;
  pending: number;
}

export interface Campaign {
  id: string;
  post_id: string;
  name: string;
  scheduled_at: string;
  timezone: string;
  status: CampaignStatus;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignDetail extends Campaign {
  targets: Target[];
  progress: CampaignProgress;
}

export interface CampaignPage {
  items: CampaignDetail[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface CalendarEntry {
  id: string;
  name: string;
  scheduled_at: string;
  status: CampaignStatus;
  timezone: string;
  target_count: number;
}

export interface CalendarResponse {
  from: string;
  to: string;
  entries: CalendarEntry[];
}

export interface ManualPackage {
  target_id: string;
  campaign_name: string;
  group_name: string;
  group_url: string;
  title: string;
  text: string;
  media: {
    index: number;
    file_name: string;
    mime_type: string;
    file_size: number;
    checksum: string;
  }[];
  prepared_at: string;
  instructions: string[];
}

export type ExecutionStatus =
  | "PROCESSING"
  | "PUBLISHED"
  | "FAILED"
  | "UNKNOWN"
  | "REQUIRES_ACTION";

export interface Execution {
  id: string;
  campaign_target_id: string;
  adapter: string;
  attempt_number: number;
  status: ExecutionStatus;
  started_at: string;
  finished_at: string | null;
  error_message: string | null;
  external_reference: string | null;
}

export interface ExecutionListPage {
  items: Execution[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface ExecutionSummary {
  targets: Record<string, number>;
  attempts: Record<string, number>;
}

export type ConnectionStatus = "CONNECTED" | "UNAVAILABLE" | "DISCONNECTED";
export type ConnectionType = "SESSION" | "PAGE_TOKEN";

export interface Account {
  id: string;
  account_name: string;
  connection_status: ConnectionStatus;
  connection_type: ConnectionType;
  external_account_id: string | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivityEntry {
  id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ActivityPage {
  items: ActivityEntry[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface CrmStats {
  contacts_total: number;
  contacts_new: number;
  contacts_converted: number;
  appointments_scheduled: number;
  conversion_rate: number;
}

export interface Overview {
  groups: { total: number; active: number };
  posts: { total: number; drafts: number };
  campaigns: Record<string, number>;
  targets: Record<string, number>;
  upcoming: {
    id: string;
    name: string;
    scheduled_at: string;
    status: string;
    target_count: number;
  }[];
  recent_activity: ActivityEntry[];
  crm: CrmStats;
}

export type ContactSource = "MANUAL" | "FORM" | "IMPORT" | "META_LEAD_FORM" | "OTHER";
export type ContactStatus =
  | "NEW"
  | "CONTACTED"
  | "QUALIFIED"
  | "APPOINTMENT_SCHEDULED"
  | "CONVERTED"
  | "LOST";
export type AppointmentStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export interface Contact {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  source: ContactSource;
  status: ContactStatus;
  campaign_id: string | null;
  post_id: string | null;
  group_id: string | null;
  target_id: string | null;
  source_snapshot: {
    campaign_name?: string;
    group_name?: string;
    post_title?: string;
  };
  notes: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ContactPage {
  items: Contact[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface Appointment {
  id: string;
  contact_id: string;
  scheduled_at: string;
  timezone: string;
  status: AppointmentStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentPage {
  items: Appointment[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface SourceMetric {
  source: string;
  total: number;
  converted: number;
  conversion_rate: number;
}

export interface CampaignMetric {
  campaign_id: string | null;
  campaign_name: string;
  total: number;
  converted: number;
  conversion_rate: number;
}

export interface CrmMetrics {
  contacts_total: number;
  contacts_new: number;
  contacts_converted: number;
  appointments_scheduled: number;
  conversion_rate: number;
  by_source: SourceMetric[];
  by_campaign: CampaignMetric[];
}

export interface Settings {
  language: "en" | "es" | null;
  timezone: string;
  max_attempts: number;
  retry_backoff_seconds: number;
  notifications: Record<string, boolean>;
  adapter_params: Record<string, boolean>;
  scheduler_interval_seconds: number;
  storage: { media_root: string; max_bytes: number };
  scheduler: { enabled: boolean; running: boolean; interval_seconds: number };
  adapters: string[];
}

export interface ExtensionSettings {
  enabled: boolean;
  max_per_hour: number;
  max_per_day: number;
  min_delay_s: number;
  max_delay_s: number;
  cooldown_until: string | null;
}

export interface ExtensionDevice {
  id: string;
  name: string;
  last_seen_at: string | null;
  revoked_at: string | null;
  created_at: string;
  /** True when the device heartbeated within the presence window. */
  online: boolean;
}

export interface ExtensionPairingCode {
  code: string;
  expires_at: string;
}
