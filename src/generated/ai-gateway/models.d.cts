export type { GeneratedModelsBySurface } from "@lovable.dev/ai-gateway";

declare namespace ModelContract_73a1fc6a220d2b67 {
export type paths = Record<string, never>;
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        GatewayErrorObject: {
            code?: string | null;
            message: string;
            metadata?: Record<string, never>;
            param?: unknown;
            type?: string;
        };
        GatewayErrorResponse: {
            error: components["schemas"]["GatewayErrorObject"];
            usage?: unknown;
        };
        Input_AllowedToolsParam: {
            mode?: ("auto" | "any" | "none" | "validated") | string;
            tools?: string[];
        };
        Input_AnnotationParam: components["schemas"]["Input_SpeechAnnotationParam"] | components["schemas"]["Input_URLCitationParam"] | components["schemas"]["Input_PlaceCitationParam"] | components["schemas"]["Input_WordInfoParam"] | components["schemas"]["Input_FileCitationParam"];
        Input_FileCitationParam: {
            custom_metadata?: {
                [key: string]: unknown;
            };
            document_uri?: string;
            end_index?: number;
            file_name?: string;
            media_id?: string;
            page_number?: number;
            source?: string;
            start_index?: number;
            
            type: "file_citation";
        };
        Input_GenerationConfigParam: {
            image_config?: components["schemas"]["Input_ImageConfigParam"];
            max_output_tokens?: number;
            seed?: number;
            speech_config?: components["schemas"]["Input_SpeechConfigUnionParam"];
            stop_sequences?: string[];
            temperature?: number;
            thinking_level?: ("minimal" | "low" | "medium" | "high") | string;
            thinking_summaries?: ("auto" | "none") | string;
            tool_choice?: components["schemas"]["Input_ToolChoiceParam"];
            top_p?: number;
            transcription_config?: components["schemas"]["Input_TranscriptionConfigParam"];
            video_config?: components["schemas"]["Input_VideoConfigParam"];
        };
        Input_ImageConfigParam: {
            aspect_ratio?: ("1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "4:5" | "5:4" | "9:16" | "16:9" | "21:9" | "1:8" | "8:1" | "1:4" | "4:1") | string;
            image_size?: ("1K" | "2K" | "4K" | "512") | string;
        };
        Input_ImageContentParam: {
            data: string;
            mime_type?: ("image/png" | "image/jpeg" | "image/webp" | "image/heic" | "image/heif" | "image/gif" | "image/bmp" | "image/tiff") | string;
            resolution?: ("low" | "medium" | "high" | "ultra_high") | string;
            
            type: "image";
        };
        Input_PlaceCitationParam: {
            end_index?: number;
            name?: string;
            place_id?: string;
            review_snippets?: components["schemas"]["Input_ReviewSnippetParam"][];
            start_index?: number;
            
            type: "place_citation";
            url?: string;
        };
        Input_ProcessingParam: components["schemas"]["Input_StaticMediaProcessingParam"] | ("static" | "agentic") | string;
        Input_ReviewSnippetParam: {
            review_id?: string;
            title?: string;
            url?: string;
        };
        Input_SafetySettingParam: {
            method?: ("severity" | "probability") | string;
            threshold: ("block_low_and_above" | "block_medium_and_above" | "block_only_high" | "block_none" | "off") | string;
            type: ("hate_speech" | "dangerous_content" | "harassment" | "sexually_explicit" | "civic_integrity" | "image_hate" | "image_dangerous_content" | "image_harassment" | "image_sexually_explicit" | "jailbreak") | string;
        };
        Input_SmartTranscriptionModeParam: {
            
            type: "smart";
        };
        Input_SpeakerConfigParam: {
            speakers?: components["schemas"]["Input_SpeechConfigParam"][];
        };
        Input_SpeechAnnotationParam: {
            end_index?: number;
            speaker?: string;
            start_index?: number;
            style?: string;
            
            type: "speech_metadata";
        };
        Input_SpeechConfigParam: {
            language?: string;
            speaker?: string;
            voice?: string;
        };
        Input_SpeechConfigUnionParam: components["schemas"]["Input_SpeakerConfigParam"] | components["schemas"]["Input_SpeechConfigParam"][];
        Input_StaticMediaProcessingParam: {
            end_offset?: string;
            fps?: number;
            start_offset?: string;
            
            type: "static";
        };
        Input_TextContentParam: {
            annotations?: components["schemas"]["Input_AnnotationParam"][];
            text: string;
            
            type: "text";
        };
        Input_ToolChoiceConfigParam: {
            allowed_tools?: components["schemas"]["Input_AllowedToolsParam"];
        };
        Input_ToolChoiceParam: components["schemas"]["Input_ToolChoiceConfigParam"] | ("auto" | "any" | "none" | "validated") | string;
        Input_TranscriptionConfigModeParam: components["schemas"]["Input_TranscriptionModeParam"] | ("verbatim" | "smart") | string;
        Input_TranscriptionConfigParam: {
            adaptation_phrases?: string[];
            custom_vocabulary?: string[];
            diarization_mode?: string;
            language_codes?: string[];
            language_hints?: string[];
            mode?: components["schemas"]["Input_TranscriptionConfigModeParam"];
            timestamp_granularities?: string[];
        };
        Input_TranscriptionModeParam: components["schemas"]["Input_SmartTranscriptionModeParam"] | components["schemas"]["Input_VerbatimTranscriptionModeParam"];
        Input_URLCitationParam: {
            end_index?: number;
            start_index?: number;
            title?: string;
            
            type: "url_citation";
            url?: string;
        };
        Input_VerbatimTranscriptionModeParam: {
            diarization_mode?: string;
            timestamp_granularities?: string[];
            
            type: "verbatim";
        };
        Input_VideoConfigParam: {
            task?: ("text_to_video" | "image_to_video" | "reference_to_video" | "edit" | "extend") | string;
        };
        Input_VideoContentParam: {
            
            data: string;
            mime_type?: ("video/mp4" | "video/mpeg" | "video/mpg" | "video/mov" | "video/avi" | "video/x-flv" | "video/webm" | "video/wmv" | "video/3gpp") | string;
            name?: string;
            processing?: components["schemas"]["Input_ProcessingParam"];
            resolution?: ("low" | "medium" | "high" | "ultra_high") | string;
            
            type: "video";
        };
        Input_WordInfoParam: {
            end_index?: number;
            end_offset?: string;
            speaker?: string;
            start_index?: number;
            start_offset?: string;
            text?: string;
            
            type: "word_info";
        };
        InteractionRequest: {
            generation_config?: components["schemas"]["Input_GenerationConfigParam"];
            input: string | (components["schemas"]["Input_TextContentParam"] | components["schemas"]["Input_ImageContentParam"] | components["schemas"]["Input_VideoContentParam"])[];
            
            model: "google/gemini-omni-1.2-flash";
            response_format: components["schemas"]["OmniVideoFormat"] | components["schemas"]["OmniVideoFormat"][];
            safety_settings?: components["schemas"]["Input_SafetySettingParam"][];
            stream?: boolean;
            system_instruction?: string;
        } & components["schemas"]["OmniSafeValue"];
        OmniSafeValue: (string | number | boolean | null) | components["schemas"]["OmniSafeValue"][] | {
            [key: string]: components["schemas"]["OmniSafeValue"];
        };
        OmniVideoFormat: {
            aspect_ratio?: string;
            
            duration: string;
            
            resolution: "360p" | "720p" | "1080p" | "4k";
            
            type: "video";
        };
        VideoEvent: components["schemas"]["VideoJob"] | components["schemas"]["VideoStreamError"] | components["schemas"]["GatewayErrorResponse"];
        VideoJob: {
            completed_at?: number;
            created_at: number;
            error?: components["schemas"]["VideoJobError"];
            expires_at: number;
            id: string;
            lovable_billed_milli_credits?: number;
            model: string;
            
            object: "video";
            progress: number;
            seconds: string;
            size: string;
            
            status: "queued" | "in_progress" | "completed" | "failed";
        };
        VideoJobError: {
            code: string;
            message: string;
        };
        VideoStreamError: {
            message: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;

}
declare module "@lovable.dev/ai-gateway" {
  interface GeneratedModelsBySurface {
    "chat-completions": "google/gemini-2.5-flash-image" | "google/gemini-3-flash-preview" | "google/gemini-3-pro-image" | "google/gemini-3.1-flash-image" | "google/gemini-3.1-flash-lite" | "google/gemini-3.1-pro-preview" | "google/gemini-3.5-flash" | "google/gemini-3.7-flash" | "google/gemini-3.8-flash" | "openai/chat-latest" | "openai/gpt-5" | "openai/gpt-5-mini" | "openai/gpt-5-nano" | "openai/gpt-5.2" | "openai/gpt-5.4" | "openai/gpt-5.4-mini" | "openai/gpt-5.4-nano" | "openai/gpt-5.5" | "openai/gpt-5.6-luna" | "openai/gpt-5.6-sol" | "openai/gpt-5.6-terra" | "openai/gpt-6-astra";
    "responses": "openai/chat-latest" | "openai/gpt-5" | "openai/gpt-5-mini" | "openai/gpt-5-nano" | "openai/gpt-5.2" | "openai/gpt-5.4" | "openai/gpt-5.4-mini" | "openai/gpt-5.4-nano" | "openai/gpt-5.4-pro" | "openai/gpt-5.5" | "openai/gpt-5.5-pro" | "openai/gpt-5.6-luna" | "openai/gpt-5.6-sol" | "openai/gpt-5.6-terra" | "openai/gpt-6-astra";
    "messages": never;
    "interactions": never;
    "image-generation": "google/gemini-2.5-flash-image" | "google/gemini-3-pro-image" | "google/gemini-3.1-flash-image" | "google/gemini-3.1-flash-lite-image" | "openai/gpt-image-2";
    "image-edit": "openai/gpt-image-2";
    "embeddings": "google/gemini-embedding-001" | "google/gemini-embedding-2" | "openai/text-embedding-3-large" | "openai/text-embedding-3-small";
    "speech": "google/gemini-2.5-flash-lite-preview-tts" | "google/gemini-2.5-flash-tts" | "google/gemini-2.5-pro-tts" | "google/gemini-3.1-flash-tts-preview" | "openai/gpt-4o-mini-tts";
    "transcription": "google/gemini-3.5-transcribe" | "openai/gpt-4o-mini-transcribe" | "openai/gpt-4o-transcribe";
    "music": never;
    "videos": "google/gemini-omni-1.1-flash" | "google/gemini-omni-1.2-flash" | "google/veo-3.1" | "google/veo-3.1-fast" | "google/veo-3.1-lite";
    "systemone": never;
    "live": never;
  }
  interface ModelDeprecations {
    "google/gemini-2.5-flash-image": { replacedBy: "google/gemini-3-pro-image" };
    "google/gemini-2.5-flash-lite-preview-tts": { replacedBy: "google/gemini-2.5-flash-tts" };
    "google/gemini-3.1-flash-image": Record<string, never>;
    "google/gemini-3.5-flash": { replacedBy: "google/gemini-3.8-flash" };
    "google/gemini-3.7-flash": { replacedBy: "google/gemini-3.8-flash" };
    "openai/gpt-4o-mini-transcribe": Record<string, never>;
    "openai/gpt-4o-mini-tts": Record<string, never>;
    "openai/gpt-4o-transcribe": Record<string, never>;
    "openai/gpt-5": { replacedBy: "openai/gpt-5.6-sol" };
    "openai/gpt-5-mini": { replacedBy: "openai/gpt-5.6-terra" };
    "openai/gpt-5-nano": { replacedBy: "openai/gpt-5.6-luna" };
    "openai/gpt-5.2": { replacedBy: "openai/gpt-5.6-sol" };
    "openai/gpt-5.4-nano": { replacedBy: "openai/gpt-6-luna" };
    "openai/gpt-5.4-pro": { replacedBy: "openai/gpt-5.5-pro" };
  }
  interface ModelRetirements {
    "anthropic/claude-haiku-4-5": { replacedBy: "anthropic/claude-haiku-5-5" };
    "anthropic/claude-haiku-4-5-20251001": { replacedBy: "anthropic/claude-haiku-5-5" };
    "google/gemini-2.5-flash": { replacedBy: "google/gemini-3.8-flash" };
    "google/gemini-2.5-flash-image-preview": { replacedBy: "google/gemini-2.5-flash-image" };
    "google/gemini-2.5-flash-lite": { replacedBy: "google/gemini-3.1-flash-lite" };
    "google/gemini-2.5-pro": { replacedBy: "google/gemini-3.8-flash" };
    "google/gemini-3-pro-image-preview": { replacedBy: "google/gemini-3-pro-image" };
    "google/gemini-3-pro-preview": { replacedBy: "google/gemini-3.1-pro-preview" };
    "google/gemini-3.1-flash-image-preview": { replacedBy: "google/gemini-3.1-flash-image" };
    "google/gemini-3.1-flash-lite-preview": { replacedBy: "google/gemini-3.1-flash-lite" };
    "google/gemini-3.6-flash": { replacedBy: "google/gemini-3.8-flash" };
    "google/gemini-embedding-2-preview": { replacedBy: "google/gemini-embedding-2" };
    "openai/gpt-image-1-mini": { replacedBy: "openai/gpt-image-2.5-flare" };
  }
  interface VideoFieldsByModel {
    "google/gemini-omni-1.2-flash": ModelContract_73a1fc6a220d2b67.components["schemas"]["InteractionRequest"];
  }
  interface VideoResponseByModel {
    "google/gemini-omni-1.2-flash": ModelContract_73a1fc6a220d2b67.components["schemas"]["VideoJob"];
  }
  interface VideoEventByModel {
    "google/gemini-omni-1.2-flash": ModelContract_73a1fc6a220d2b67.components["schemas"]["VideoEvent"];
  }
}
