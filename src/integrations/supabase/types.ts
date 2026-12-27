export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      chat_uploads: {
        Row: {
          created_at: string
          device_id: string | null
          id: string
          kind: string
          media_type: string
          name: string
          network_hash: string | null
          plan: string
          size_bytes: number
          storage_path: string
          thread_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id?: string | null
          id?: string
          kind: string
          media_type: string
          name: string
          network_hash?: string | null
          plan: string
          size_bytes: number
          storage_path: string
          thread_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string | null
          id?: string
          kind?: string
          media_type?: string
          name?: string
          network_hash?: string | null
          plan?: string
          size_bytes?: number
          storage_path?: string
          thread_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          created_at: string
          id: string
          parts: NonNullable<Json>
          role: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parts: NonNullable<Json>
          role: string
          thread_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          parts?: NonNullable<Json>
          role?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          preferences: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          preferences?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          preferences?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          created_at: string
          current_period_end: string | null
          id: string
          plan: string
          provider: string | null
          provider_customer_id: string | null
          provider_subscription_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan?: string
          provider?: string | null
          provider_customer_id?: string | null
          provider_subscription_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan?: string
          provider?: string | null
          provider_customer_id?: string | null
          provider_subscription_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      threads: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      video_scenes: {
        Row: {
          created_at: string
          id: string
          job_id: string | null
          position: number
          prompt: string
          status: string
          storage_path: string | null
          updated_at: string
          user_id: string
          video_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_id?: string | null
          position: number
          prompt: string
          status?: string
          storage_path?: string | null
          updated_at?: string
          user_id: string
          video_id: string
        }
        Update: {
          created_at?: string
          id?: string
          job_id?: string | null
          position?: number
          prompt?: string
          status?: string
          storage_path?: string | null
          updated_at?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_scenes_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id"]
          },
        ]
      }
      videos: {
        Row: {
          created_at: string
          duration_seconds: number
          error: string | null
          id: string
          job_id: string | null
          kind: string
          prompt: string
          scene_count: number
          scenes_done: number
          status: string
          storage_path: string | null
          storyboard: Json | null
          style: string
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds: number
          error?: string | null
          id?: string
          job_id?: string | null
          kind?: string
          prompt: string
          scene_count?: number
          scenes_done?: number
          status?: string
          storage_path?: string | null
          storyboard?: Json | null
          style: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number
          error?: string | null
          id?: string
          job_id?: string | null
          kind?: string
          prompt?: string
          scene_count?: number
          scenes_done?: number
          status?: string
          storage_path?: string | null
          storyboard?: Json | null
          style?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_projects: {
        Row: {
          id: string
          user_id: string
          title: string
          description: string
          status: string
          metadata: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          title: string
          description?: string
          status?: string
          metadata?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          title?: string
          description?: string
          status?: string
          metadata?: Json
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      agent_execution_sessions: {
        Row: {
          id: string
          project_id: string
          user_id: string
          status: string
          execution_mode: string
          checkpoint: string
          plan_snapshot: Json
          planned_task_ids: string[]
          current_wave: string[]
          checkpoint_acknowledged_by: string | null
          checkpoint_acknowledged_at: string | null
          checkpoint_summary: string | null
          created_at: string
          updated_at: string
          finished_at: string | null
        }
        Insert: {
          id?: string
          project_id: string
          user_id: string
          status: string
          execution_mode: string
          checkpoint: string
          plan_snapshot?: Json
          planned_task_ids?: string[]
          current_wave?: string[]
          checkpoint_acknowledged_by?: string | null
          checkpoint_acknowledged_at?: string | null
          checkpoint_summary?: string | null
          created_at?: string
          updated_at?: string
          finished_at?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          status?: string
          execution_mode?: string
          checkpoint?: string
          plan_snapshot?: Json
          planned_task_ids?: string[]
          current_wave?: string[]
          checkpoint_acknowledged_by?: string | null
          checkpoint_acknowledged_at?: string | null
          checkpoint_summary?: string | null
          created_at?: string
          updated_at?: string
          finished_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_execution_sessions_project_id_user_id_fkey"
            columns: ["project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "agent_projects"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      agent_execution_session_events: {
        Row: {
          id: string
          session_id: string
          project_id: string
          user_id: string
          event_type: string
          payload: Json
          created_at: string
        }
        Insert: {
          id?: string
          session_id: string
          project_id: string
          user_id: string
          event_type: string
          payload?: Json
          created_at?: string
        }
        Update: {
          id?: string
          session_id?: string
          project_id?: string
          user_id?: string
          event_type?: string
          payload?: Json
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_execution_session_events_session_id_project_id_user_id_fkey"
            columns: ["session_id", "project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "agent_execution_sessions"
            referencedColumns: ["id", "project_id", "user_id"]
          },
        ]
      }
      agent_tasks: {
        Row: {
          id: string
          project_id: string
          user_id: string
          title: string
          description: string
          status: string
          assigned_to: string
          priority: number
          input: Json
          output: Json
          lease_owner: string | null
          lease_expires_at: string | null
          execution_session_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          project_id: string
          user_id: string
          title: string
          description?: string
          status?: string
          assigned_to?: string
          priority?: number
          input?: Json
          output?: Json
          lease_owner?: string | null
          lease_expires_at?: string | null
          execution_session_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          title?: string
          description?: string
          status?: string
          assigned_to?: string
          priority?: number
          input?: Json
          output?: Json
          lease_owner?: string | null
          lease_expires_at?: string | null
          execution_session_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      agent_task_dependencies: {
        Row: {
          project_id: string
          user_id: string
          task_id: string
          depends_on_task_id: string
          created_at: string
        }
        Insert: {
          project_id: string
          user_id: string
          task_id: string
          depends_on_task_id: string
          created_at?: string
        }
        Update: {
          project_id?: string
          user_id?: string
          task_id?: string
          depends_on_task_id?: string
          created_at?: string
        }
        Relationships: []
      }
      agent_artifacts: {
        Row: {
          id: string
          project_id: string
          task_id: string | null
          user_id: string
          name: string
          kind: string
          media_type: string | null
          storage_path: string | null
          external_url: string | null
          version: number
          checksum: string | null
          created_by: string
          metadata: Json
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          task_id?: string | null
          user_id: string
          name: string
          kind?: string
          media_type?: string | null
          storage_path?: string | null
          external_url?: string | null
          version?: number
          checksum?: string | null
          created_by?: string
          metadata?: Json
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          task_id?: string | null
          user_id?: string
          name?: string
          kind?: string
          media_type?: string | null
          storage_path?: string | null
          external_url?: string | null
          version?: number
          checksum?: string | null
          created_by?: string
          metadata?: Json
          created_at?: string
        }
        Relationships: []
      }
      agent_task_events: {
        Row: {
          id: string
          project_id: string
          task_id: string
          user_id: string
          actor: string
          event_type: string
          payload: Json
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          task_id: string
          user_id: string
          actor: string
          event_type: string
          payload?: Json
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          task_id?: string
          user_id?: string
          actor?: string
          event_type?: string
          payload?: Json
          created_at?: string
        }
        Relationships: []
      }
      agent_project_files: {
        Row: {
          id: string
          project_id: string
          task_id: string
          user_id: string
          path: string
          content: string
          version: number
          is_current: boolean
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          task_id: string
          user_id: string
          path: string
          content: string
          version: number
          is_current?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          task_id?: string
          user_id?: string
          path?: string
          content?: string
          version?: number
          is_current?: boolean
          created_at?: string
        }
        Relationships: []
      }
      agent_project_events: {
        Row: {
          id: string
          project_id: string
          user_id: string
          actor: string
          event_type: string
          payload: Json
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          user_id: string
          actor: string
          event_type: string
          payload?: Json
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          actor?: string
          event_type?: string
          payload?: Json
          created_at?: string
        }
        Relationships: []
      }
      agent_project_requirements: {
        Row: {
          id: string
          project_id: string
          user_id: string
          title: string
          description: string
          category: string
          priority: string
          status: string
          acceptance_criteria: string[]
          created_by: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          project_id: string
          user_id: string
          title: string
          description?: string
          category?: string
          priority?: string
          status?: string
          acceptance_criteria?: string[]
          created_by?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          title?: string
          description?: string
          category?: string
          priority?: string
          status?: string
          acceptance_criteria?: string[]
          created_by?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      agent_project_decisions: {
        Row: {
          id: string
          project_id: string
          user_id: string
          title: string
          decision: string
          rationale: string
          alternatives: string[]
          supersedes_id: string | null
          created_by: string
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          user_id: string
          title: string
          decision: string
          rationale?: string
          alternatives?: string[]
          supersedes_id?: string | null
          created_by?: string
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          title?: string
          decision?: string
          rationale?: string
          alternatives?: string[]
          supersedes_id?: string | null
          created_by?: string
          created_at?: string
        }
        Relationships: []
      }
      agent_usage_budgets: {
        Row: {
          user_id: string
          enabled: boolean
          per_run_limit_micro_usd: number
          daily_limit_micro_usd: number
          monthly_limit_micro_usd: number
          created_at: string
          updated_at: string
        }
        Insert: {
          user_id: string
          enabled?: boolean
          per_run_limit_micro_usd?: number
          daily_limit_micro_usd?: number
          monthly_limit_micro_usd?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          user_id?: string
          enabled?: boolean
          per_run_limit_micro_usd?: number
          daily_limit_micro_usd?: number
          monthly_limit_micro_usd?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      agent_usage_reservations: {
        Row: {
          id: string
          user_id: string
          project_id: string | null
          task_id: string | null
          provider: string
          operation: string
          idempotency_key: string
          status: string
          reserved_micro_usd: number
          actual_micro_usd: number
          expires_at: string
          created_at: string
          settled_at: string | null
          metadata: Json
        }
        Insert: {
          id?: string
          user_id: string
          project_id?: string | null
          task_id?: string | null
          provider: string
          operation: string
          idempotency_key: string
          status?: string
          reserved_micro_usd: number
          actual_micro_usd?: number
          expires_at: string
          created_at?: string
          settled_at?: string | null
          metadata?: Json
        }
        Update: {
          id?: string
          user_id?: string
          project_id?: string | null
          task_id?: string | null
          provider?: string
          operation?: string
          idempotency_key?: string
          status?: string
          reserved_micro_usd?: number
          actual_micro_usd?: number
          expires_at?: string
          created_at?: string
          settled_at?: string | null
          metadata?: Json
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      claim_agent_task: {
        Args: { p_task_id: string; p_lease_seconds?: number }
        Returns: Database["public"]["Tables"]["agent_tasks"]["Row"][]
      }
      claim_lumquo_agent_task: {
        Args: { p_task_id: string; p_lease_seconds?: number }
        Returns: Database["public"]["Tables"]["agent_tasks"]["Row"][]
      }
      accept_agent_code_task: {
        Args: { p_task_id: string }
        Returns: Json
      }
      restore_agent_project_file: {
        Args: { p_file_id: string }
        Returns: Json
      }
      create_agent_blueprint_plan: {
        Args: { p_project_id: string; p_tasks: Json }
        Returns: Json
      }
      reserve_agent_usage: {
        Args: {
          p_user_id: string
          p_project_id: string | null
          p_task_id: string | null
          p_provider: string
          p_operation: string
          p_reserved_micro_usd: number
          p_idempotency_key: string
          p_ttl_seconds?: number
        }
        Returns: Json
      }
      settle_agent_usage: {
        Args: { p_reservation_id: string; p_actual_micro_usd: number }
        Returns: Json
      }
      release_agent_usage: {
        Args: { p_reservation_id: string }
        Returns: boolean
      }
      start_agent_execution_session: {
        Args: {
          p_project_id: string
          p_checkpoint: string
          p_plan_snapshot: Json
          p_confirmed: boolean
        }
        Returns: Database["public"]["Tables"]["agent_execution_sessions"]["Row"]
      }
      resume_agent_execution_session: {
        Args: {
          p_session_id: string
          p_confirmed: boolean
          p_test_passed?: boolean
          p_checkpoint_summary?: string | null
        }
        Returns: Database["public"]["Tables"]["agent_execution_sessions"]["Row"]
      }
      cancel_agent_execution_session: {
        Args: { p_session_id: string; p_confirmed: boolean }
        Returns: Database["public"]["Tables"]["agent_execution_sessions"]["Row"]
      }
      read_agent_execution_task_project_file: {
        Args: { p_session_id: string; p_task_id: string; p_path: string }
        Returns: { path: string; content: string; version: number }[]
      }
    }
    Enums: {
      app_role: "owner"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["owner"],
    },
  },
} as const
