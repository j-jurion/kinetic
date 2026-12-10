import type { ActivityBadge } from '../activities/badges'

export interface Activity {
  id: number
  name: string
  sport: string
  /** training, social or race. */
  kind: string
  /** recovery, easy, tempo or interval; null when not set. */
  intensity: string | null
  date: string
  duration_seconds: number
  distance_meters: number | null
  elevation_gain_meters: number | null
  avg_heart_rate: number | null
  max_heart_rate: number | null
  avg_speed_ms: number | null
  max_speed_ms: number | null
  avg_cadence: number | null
  avg_power: number | null
  calories: number | null
  notes: string | null
  /** Swims only: pool, open_water or unknown; null for other sports (and swims not looked at yet). */
  swim_location: 'pool' | 'open_water' | 'unknown' | null
  /** The pool's length in metres, for a pool swim whose file gives it. */
  pool_length_meters: number | null
  parent_id: number | null
  garmin_activity_id: number | null
  has_route: boolean
  /** The gear used (see Gear), if any. */
  gear_id?: number | null
  /** What the activity stands out for (see badges.ts); only where an endpoint adds them. */
  badges?: ActivityBadge[]
}

export interface ActivityRow extends Activity {
  parent_sport?: string | null
}

export interface Lap {
  id: number
  lap_number: number
  duration_seconds: number | null
  distance_meters: number | null
  avg_speed_ms: number | null
  avg_heart_rate: number | null
  elevation_gain: number | null
}

export interface BestEffort {
  id: number
  activity_id: number
  sport: string
  distance_meters: number
  duration_seconds: number
  date: string
  year: number
  /** "official": a race result's official time; "race": the whole time of a race whose GPS measured it slightly short. */
  source?: 'gps' | 'race' | 'official'
  /** The distance a "race" effort's activity measured. */
  measured_meters?: number | null
}

export interface RankedBestEffort extends BestEffort {
  rank: number
}

export interface BestEffortRow extends BestEffort {
  activity_name: string
  /** The activity's badges, on the attempts at one distance. */
  badges?: ActivityBadge[]
  kind: string
  /** Marked as a race, or has an official race result. */
  is_race: boolean
  elevation_gain_meters: number | null
  parent_sport: string | null
  /** Swims: where the activity was (see Activity.swim_location); absent from older servers. */
  swim_location?: 'pool' | 'open_water' | 'unknown' | null
}

export type GearKind = 'shoes' | 'bike' | 'other'

/** Shoes, a bike or other equipment, with what it has done (GET /gear). */
export interface Gear {
  id: number
  name: string
  kind: GearKind
  brand: string | null
  model: string | null
  /** Sports whose new activities get this gear by default. */
  sports: string[]
  /** Distance it had done before Kinetic tracked it. */
  start_distance_meters: number
  /** Distance after which it is due for replacement. */
  max_distance_meters: number | null
  retired: boolean
  notes: string | null
  garmin_uuid: string | null
  created_at: string
  activity_count: number
  /** Distance of its activities in Kinetic. */
  activity_distance_meters: number
  /** Total distance: the starting distance plus its activities. */
  distance_meters: number
  duration_seconds: number
  elevation_gain_meters: number
  first_used: string | null
  last_used: string | null
}

export interface Friend {
  id: number
  name: string
  email: string | null
  /** The friend's Kinetic username, once linked through an accepted friend request. */
  username?: string | null
  /** Top-level activities together (only in the /friends list). */
  activity_count?: number
  last_activity_date?: string | null
}

export interface FriendRequest {
  id: number
  /** The other account: the sender of an incoming request, the recipient of an outgoing one. */
  username: string
  created_at: string
  /** For outgoing requests: the friend without an account to link once accepted. */
  friend_id: number | null
}

export interface FriendRequests {
  incoming: FriendRequest[]
  outgoing: FriendRequest[]
}

/** One of your activities that was probably done with a linked friend who is not tagged on it. */
export interface TogetherSuggestion {
  activity: { id: number; name: string; date: string; sport: string }
  friend: { id: number; name: string }
}

export type UserRelation = 'friend' | 'incoming' | 'outgoing' | 'none'

export interface UserSearchResult {
  username: string
  status: UserRelation
  request_id: number | null
}

export interface RaceSplit {
  id?: number
  label: string
  order?: number
  duration_seconds: number | null
  rank: number | null
}

export interface RaceResult {
  id?: number
  activity_id?: number
  official_time_seconds: number | null
  bib_number: string | null
  age_group: string | null
  overall_rank: number | null
  overall_total: number | null
  gender_rank: number | null
  gender_total: number | null
  age_group_rank: number | null
  age_group_total: number | null
  results_url: string | null
  notes: string | null
  splits: RaceSplit[]
}

/** An activity tagged as a race, with its race result fields (all empty without one). */
export interface RaceRow extends RaceResult {
  /** Whether a race result was entered; without one only the recorded (GPS) data is known. */
  has_result: boolean
  activity: Activity
  parent_sport: string | null
  /** The goal the race was run for. */
  goal?: RaceGoal | null
}

export interface RaceGoal {
  id: number
  name: string
  target_seconds: number | null
}

export interface ActivityDetail {
  activity: Activity
  laps: Lap[]
  best_efforts: RankedBestEffort[]
  children: Activity[]
  parent: Activity | null
  race_result: RaceResult | null
  friends: Friend[]
  badges?: ActivityBadge[]
}

/** A climb found in an activity's elevation profile. */
export interface Climb {
  start_m: number
  end_m: number
  length_m: number
  gain_m: number
  grade_pct: number
  seconds: number
  /** Metres climbed per hour. */
  vam: number | null
}

/** One pool length of a swim. */
export interface SwimLength {
  length: number
  seconds: number
  strokes: number | null
  /** Strokes per minute. */
  stroke_rate: number | null
  stroke: string | null
  /** Seconds plus strokes for the length; lower is more efficient. */
  swolf: number | null
}

/** Per-second data of an activity, averaged into a few hundred points. */
export interface ActivityStreams {
  available: boolean
  points?: {
    t: number[]
    distance: (number | null)[]
    heart_rate: (number | null)[]
    speed: (number | null)[]
    altitude: (number | null)[]
    cadence: (number | null)[]
    power: (number | null)[]
    lat: (number | null)[]
    lon: (number | null)[]
    /** °C, from the watch (reads warm from body heat), or the weather for Apple Health workouts. */
    temperature: (number | null)[]
    /** Metres. */
    step_length: (number | null)[]
    /** Ground contact time in milliseconds. */
    ground_contact: (number | null)[]
    /** Centimetres. */
    vertical_oscillation: (number | null)[]
    /** Percent. */
    vertical_ratio: (number | null)[]
    /** Equivalent flat running speed in m/s (running sports only). */
    grade_adjusted_speed: (number | null)[]
  }
  zones?: { zone: string; low: number; high: number; seconds: number }[]
  /** The maximum heart rate the zones are based on. */
  zone_max_hr?: number | null
  /** "watch" when the zones use the watch's own maximum heart rate. */
  zone_source?: 'watch' | 'estimate'
  /** Coggan power zones, when the activity has power and an FTP is known. */
  power_zones?: { zone: string; name: string; low: number; high: number | null; seconds: number }[]
  ftp?: number | null
  climbs?: Climb[]
  lengths?: SwimLength[]
  summary?: {
    normalized_power: number | null
    /** Normalized Power / FTP. */
    intensity_factor: number | null
    /** Drop in output per heartbeat from the first to the second half; under 5% is good. */
    decoupling_pct: number | null
    avg_temperature: number | null
    /** Average grade-adjusted speed in m/s. */
    grade_adjusted_speed: number | null
    avg_step_length: number | null
    avg_ground_contact: number | null
    avg_vertical_oscillation: number | null
    avg_vertical_ratio: number | null
    weight: number | null
    /** The watch's running VO2max estimate in ml/kg/min (Garmin; runs only). */
    vo2max?: number | null
    /** The watch's training effect, 0–5. */
    aerobic_training_effect?: number | null
    anaerobic_training_effect?: number | null
  }
}

/** A triathlon, duathlon or other multisport event built from its legs (GET /api/multisport). */
export interface MultisportEvent {
  id: number
  name: string
  date: string
  sport: string
  /** Marked as a race, or has an official race result. */
  is_race: boolean
  duration_seconds: number
  /** Legs and the transitions between them, in order. */
  segments: {
    label: string
    /** swim, bike, run, other, or t1, t2, … for transitions. */
    kind: string
    seconds: number
    distance_meters: number | null
    /** The leg's activity; null for transitions. */
    activity_id: number | null
  }[]
}

/** One activity in the training overview (GET /api/training). */
export interface TrainingActivity {
  id: number
  name: string
  date: string
  sport: string
  kind: string
  intensity: string | null
  /** Set for the legs of a multisport event; the parent covers the whole event. */
  parent_id: number | null
  duration_seconds: number
  /** Moving time; use for totals (recorded durations can be broken). 0 when implausible. */
  moving_seconds: number
  distance_meters: number | null
  elevation_gain_meters: number | null
  avg_heart_rate: number | null
  avg_speed_ms: number | null
  avg_cadence: number | null
  avg_power: number | null
  /** Training load; one hour at threshold is 100. */
  load: number
  load_source: string
  /** Seconds in heart-rate zones Z1–Z5, or null without heart rate. */
  zone_seconds: number[] | null
  /** True when the zones come from the average heart rate instead of per-second data. */
  zones_estimated: boolean
  has_metrics: boolean
  /** Best average power per duration in seconds, e.g. {"300": 310}. */
  power_curve: Record<string, number> | null
  normalized_power: number | null
  ftp_setting: number | null
  weight_kg: number | null
  avg_temperature: number | null
  grade_adjusted_speed: number | null
  decoupling_pct: number | null
  avg_step_length: number | null
  avg_ground_contact: number | null
  avg_vertical_oscillation: number | null
  avg_vertical_ratio: number | null
  avg_swolf: number | null
  avg_stroke_rate: number | null
  /** Swims only: pool, open_water or unknown (see Activity). */
  swim_location: 'pool' | 'open_water' | 'unknown' | null
  pool_length_meters: number | null
  /** The watch's running VO2max estimate in ml/kg/min (Garmin; runs only). */
  vo2max: number | null
  /** The watch's training effect, 0–5. */
  aerobic_training_effect: number | null
  anaerobic_training_effect: number | null
}

export interface TrainingOverview {
  activities: TrainingActivity[]
  thresholds: {
    max_hr: number | null
    max_hr_source: string | null
    threshold_hr: number | null
    threshold_hr_source: string | null
    /** FTPs only appear when activities of that sport recorded power. */
    ftp_running: number | null
    ftp_cycling: number | null
    weight_kg: number | null
  }
  /** Activities whose metrics still need to be computed (POST /api/training/analyse). */
  pending: number
  /** Heart-rate zones as fractions of the maximum heart rate. */
  zones: { zone: string; name: string; low: number; high: number }[]
}

export interface Totals {
  count: number
  distance_meters: number
  duration_seconds: number
}

export interface BestEffortsOverview {
  records: BestEffortRow[]
  standouts: Partial<Record<'elevation' | 'distance', ActivityRow>>
  summary: Totals
}

export interface GraphTotals extends Totals {
  elevation_meters: number
}

/** One activity, reduced to what the Graphs page charts need. */
export interface GraphPoint {
  id: number
  name: string
  date: string
  sport: string
  kind: string
  intensity: string | null
  distance_meters: number | null
  duration_seconds: number
  elevation_meters: number | null
  avg_heart_rate: number | null
}

export interface GraphStats {
  activities: GraphPoint[]
}

export interface MapRoute extends Activity {
  coords: [number, number][]
}

export interface MapData {
  available: string[]
  routes: MapRoute[]
  counts: { drawn: number; total: number; without_gps: number }
}

// ── Goals and campaigns ──────────────────────────────────────────────────────

export type GoalKind = 'race' | 'pr'

/** A new best effort that is not a time: the most climbing, or the longest distance, in one activity. */
export type GoalRecord = 'elevation' | 'distance'
export type GoalPriority = 'A' | 'B' | 'C'
/**
 * upcoming: still to come or not reached yet · awaiting: race day passed, no race linked ·
 * achieved / missed: within / over the target · done: a race without a target time was run.
 */
export type GoalStatus = 'upcoming' | 'awaiting' | 'achieved' | 'missed' | 'done'

/** A race in a target time or a PR to set (GET /api/goals). */
export interface Goal {
  id: number
  kind: GoalKind
  name: string
  sport: string
  distance_meters: number | null
  target_seconds: number | null
  /** A record goal (a new best effort without a distance): the record to beat and the metres to reach. */
  record: GoalRecord | null
  target_amount: number | null
  /** The race day (YYYY-MM-DD); for a PR goal an optional deadline. */
  date: string | null
  location: string | null
  priority: GoalPriority
  notes: string | null
  campaign_id: number | null
  campaign_name: string | null
  /** The race of a race goal, found automatically on its date or picked by hand. */
  activity_id: number | null
  marked_race: boolean
  created_at: string
  status: GoalStatus
  /** The race time, or the fastest effort in a PR goal's period. */
  result_seconds: number | null
  /** The most climbing or distance in one activity of a record goal's period, in metres. */
  result_amount: number | null
  result_activity_id: number | null
  result_date: string | null
}

/**
 * How a campaign trains towards its main goal, chosen from the suggested schemes (see
 * campaignSchemes.ts): the weekly suggestions follow it.
 */
export interface CampaignScheme {
  key: 'just_enough' | 'balanced' | 'with_margin'
  runs_per_week: number
  /** Weekly running distance the build-up stops at. */
  peak_weekly_meters: number
  /** Weekly rise in base weeks; build weeks rise 2 points less. */
  ramp: number
  /** Hard sessions a week in build and in peak weeks. */
  hard_build: number
  hard_peak: number
}

/** A period of training towards goals (GET /api/campaigns). */
export interface Campaign {
  id: number
  name: string
  start_date: string
  end_date: string
  notes: string | null
  /** The chosen scheme, or null: then the suggestions follow the recent training. */
  scheme: CampaignScheme | null
  created_at: string
  updated_at: string
  goals: Goal[]
  /** Totals of its activities, excluded ones left out. */
  activity_count: number
  distance_meters: number
  duration_seconds: number
  elevation_gain_meters: number
}

export interface CampaignActivity extends Activity {
  /** Taken out of the campaign by hand. */
  excluded: boolean
}

/** A campaign with every activity in its period (GET /api/campaigns/{id}). */
export interface CampaignDetail extends Campaign {
  activities: CampaignActivity[]
}

/** A campaign an activity falls in, and in which of its weeks. */
export interface ActivityCampaign {
  id: number
  name: string
  start_date: string
  end_date: string
  week: number
  weeks: number
  /** Taken out of the campaign by hand. */
  excluded: boolean
}

/** The goals an activity is the race or the record of, and its campaigns (GET /api/activities/{id}/plan). */
export interface ActivityPlan {
  goals: Goal[]
  campaigns: ActivityCampaign[]
}
