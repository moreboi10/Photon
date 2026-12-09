export interface PoseDetails {
  stance?: string;
  head_angle?: string;
  gaze?: string;
  hands?: string;
  framing?: string;
  expression?: string;
  [key: string]: unknown;
}

export interface CameraSettings {
  focal_length_mm?: number;
  aperture?: string;
  shutter_speed?: string;
  iso?: number | string;
  aspect_ratio?: string;
  composition?: string;
  white_balance?: string;
  [key: string]: unknown;
}

export interface LightingDetails {
  key_light?: string;
  fill_light?: string;
  rim_light?: string;
  contrast_ratio?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface StyleDetails {
  color_palette?: string[];
  mood?: string;
  film_emulation?: string;
  wardrobe_notes?: string;
  [key: string]: unknown;
}

export interface AIInstructions {
  coaching_cues?: string[];
  steps?: string[];
  avoid?: string[];
  [key: string]: unknown;
}

export interface PictureCard {
  id: string;
  owner_id?: string | null;
  title: string;
  description?: string | null;
  source_type: 'explore' | 'live' | 'recreate' | 'upload' | string;
  category: string;
  reference_image_path: string;
  pose_details: PoseDetails;
  camera_settings: CameraSettings;
  lighting_details: LightingDetails;
  style_details: StyleDetails;
  ai_instructions: AIInstructions | string[];
  visibility: 'private' | 'public' | string;
  is_featured: boolean;
  created_at?: string | null;
}

export interface PictureCardCreatePayload {
  owner_id?: string | null;
  title: string;
  description?: string | null;
  source_type?: 'explore' | 'live' | 'recreate' | 'upload';
  category: string;
  reference_image_path?: string;
  image_base64?: string;
  pose_details?: PoseDetails;
  camera_settings?: CameraSettings;
  lighting_details?: LightingDetails;
  style_details?: StyleDetails;
  ai_instructions?: AIInstructions | string[];
  visibility?: 'private' | 'public';
  is_featured?: boolean;
}

export interface SaveCardResponse {
  saved: boolean;
  card_id: string;
  user_id: string;
}

export interface SharedCardItem {
  share_id: string;
  sender_id: string;
  sender_name?: string | null;
  message?: string | null;
  shared_at?: string | null;
  card: PictureCard;
}

export interface MatchedContact {
  id: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
}

export interface CollectionResponse {
  user_id: string;
  saved_cards: PictureCard[];
  created_cards: PictureCard[];
  shared_cards?: SharedCardItem[];
}

export interface AlternativeStyle {
  name: string;
  description: string;
  mood: string;
  color_palette: string[];
  camera_tweaks: string;
  pose_tweaks: string;
}

export interface CameraMetrics {
  iso: string;
  brightness: string;
  contrast: string;
  focus: string;
  angle_framing: string;
}

export interface PoseGuide {
  summary: string;
  steps: string[];
}

export interface SimpleLighting {
  current: string;
  fix: string;
}

export interface PhotoAnalysisResponse {
  summary: string;
  camera_metrics: CameraMetrics;
  pose_guide: PoseGuide;
  lighting: SimpleLighting;
  ai_instructions: string[];
  alternativeStyles: AlternativeStyle[];
}

export interface AnalysePhotoAPIResponse {
  session_id: string;
  image_path?: string | null;
  analysis: PhotoAnalysisResponse;
}

export interface RefinedPhotoResponse {
  reply: string;
  selected_style: string;
  updated_instructions: string[];
  pose_adjustments: string[];
  lighting_adjustments: string[];
  camera_adjustments: string[];
}

export interface LiveGuidanceResponse {
  status: 'adjust' | 'good' | 'capture_now';
  priority: 'high' | 'medium' | 'low';
  instruction: string;
  reason: string;
  next_check: string;
}
