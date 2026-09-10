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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      alert_acks: {
        Row: {
          alert_id: string
          created_at: string
        }
        Insert: {
          alert_id: string
          created_at?: string
        }
        Update: {
          alert_id?: string
          created_at?: string
        }
        Relationships: []
      }
      case_notes: {
        Row: {
          author: string
          body: string
          case_id: string
          created_at: string
          id: string
        }
        Insert: {
          author: string
          body: string
          case_id: string
          created_at?: string
          id?: string
        }
        Update: {
          author?: string
          body?: string
          case_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_notes_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      case_transactions: {
        Row: {
          amount: number
          asset: string
          block: number
          case_id: string
          chain: string
          counterparty: string
          counterparty_label: string | null
          created_at: string
          direction: string
          entity: string | null
          from_address: string
          hash: string
          id: string
          risk: number
          to_address: string
          ts: string
          tx_id: string
          usd: number
          vasp: string | null
        }
        Insert: {
          amount?: number
          asset: string
          block?: number
          case_id: string
          chain: string
          counterparty: string
          counterparty_label?: string | null
          created_at?: string
          direction: string
          entity?: string | null
          from_address: string
          hash: string
          id?: string
          risk?: number
          to_address: string
          ts: string
          tx_id: string
          usd?: number
          vasp?: string | null
        }
        Update: {
          amount?: number
          asset?: string
          block?: number
          case_id?: string
          chain?: string
          counterparty?: string
          counterparty_label?: string | null
          created_at?: string
          direction?: string
          entity?: string | null
          from_address?: string
          hash?: string
          id?: string
          risk?: number
          to_address?: string
          ts?: string
          tx_id?: string
          usd?: number
          vasp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "case_transactions_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      cases: {
        Row: {
          amount_usd: number
          chain: string
          created_at: string
          id: string
          investigator: string | null
          opened: string
          payload: Json
          primary_wallet: string
          priority: string | null
          status: string
          updated: string
        }
        Insert: {
          amount_usd?: number
          chain: string
          created_at?: string
          id: string
          investigator?: string | null
          opened?: string
          payload: Json
          primary_wallet: string
          priority?: string | null
          status: string
          updated?: string
        }
        Update: {
          amount_usd?: number
          chain?: string
          created_at?: string
          id?: string
          investigator?: string | null
          opened?: string
          payload?: Json
          primary_wallet?: string
          priority?: string | null
          status?: string
          updated?: string
        }
        Relationships: []
      }
      tracked_wallets: {
        Row: {
          active: boolean
          address: string
          case_id: string
          chain: string
          created_at: string
          id: string
          label: string | null
          last_checked: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          address: string
          case_id: string
          chain: string
          created_at?: string
          id?: string
          label?: string | null
          last_checked?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          case_id?: string
          chain?: string
          created_at?: string
          id?: string
          label?: string | null
          last_checked?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracked_wallets_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      vasp_requests: {
        Row: {
          case_id: string | null
          created_at: string
          id: string
          payload: Json
          status: string
        }
        Insert: {
          case_id?: string | null
          created_at?: string
          id: string
          payload: Json
          status: string
        }
        Update: {
          case_id?: string | null
          created_at?: string
          id?: string
          payload?: Json
          status?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      case_stats: { Args: { p_case_id: string }; Returns: Json }
      top_counterparties: {
        Args: { p_case_id: string; p_limit?: number }
        Returns: {
          counterparty: string
          entity: string
          label: string
          last_seen: string
          top_risk: number
          total_usd: number
          transfers: number
          vasp: string
        }[]
      }
      workspace_stats: { Args: never; Returns: Json }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
