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
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      bill_payments: {
        Row: {
          amount_cents: number
          bill_id: string
          created_at: string
          created_by: string | null
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          organization_id: string
          paid_on: string
          reference: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          bill_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method: Database["public"]["Enums"]["payment_method"]
          organization_id: string
          paid_on: string
          reference?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          bill_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          organization_id?: string
          paid_on?: string
          reference?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bill_payments_organization_id_bill_id_fkey"
            columns: ["organization_id", "bill_id"]
            isOneToOne: false
            referencedRelation: "bills"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "bill_payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      bills: {
        Row: {
          amount_cents: number
          approved_at: string | null
          approved_by: string | null
          bill_date: string
          contact_id: string
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          due_on: string | null
          file_id: string | null
          id: string
          job_id: string
          organization_id: string
          paid_cents: number
          purchase_order_id: string | null
          rejection_reason: string | null
          source: Database["public"]["Enums"]["bill_source"]
          status: Database["public"]["Enums"]["bill_status"]
          updated_at: string
          vendor_ref: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          approved_at?: string | null
          approved_by?: string | null
          bill_date: string
          contact_id: string
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          file_id?: string | null
          id?: string
          job_id: string
          organization_id: string
          paid_cents?: number
          purchase_order_id?: string | null
          rejection_reason?: string | null
          source?: Database["public"]["Enums"]["bill_source"]
          status?: Database["public"]["Enums"]["bill_status"]
          updated_at?: string
          vendor_ref?: string | null
        }
        Update: {
          amount_cents?: number
          approved_at?: string | null
          approved_by?: string | null
          bill_date?: string
          contact_id?: string
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          file_id?: string | null
          id?: string
          job_id?: string
          organization_id?: string
          paid_cents?: number
          purchase_order_id?: string | null
          rejection_reason?: string | null
          source?: Database["public"]["Enums"]["bill_source"]
          status?: Database["public"]["Enums"]["bill_status"]
          updated_at?: string
          vendor_ref?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bills_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bills_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "bills_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bills_organization_id_job_id_contact_id_purchase_order_id_fkey"
            columns: [
              "organization_id",
              "job_id",
              "contact_id",
              "purchase_order_id",
            ]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["organization_id", "job_id", "contact_id", "id"]
          },
          {
            foreignKeyName: "bills_organization_id_job_id_file_id_fkey"
            columns: ["organization_id", "job_id", "file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "bills_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      budget_lines: {
        Row: {
          budget_id: string
          change_order_id: string | null
          cost_cents: number
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          description: string
          id: string
          notes: string | null
          organization_id: string
          price_cents: number
          qty: number
          unit: Database["public"]["Enums"]["unit"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          budget_id: string
          change_order_id?: string | null
          cost_cents: number
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          notes?: string | null
          organization_id: string
          price_cents: number
          qty: number
          unit: Database["public"]["Enums"]["unit"]
          updated_at?: string
        }
        Update: {
          budget_id?: string
          change_order_id?: string | null
          cost_cents?: number
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          notes?: string | null
          organization_id?: string
          price_cents?: number
          qty?: number
          unit?: Database["public"]["Enums"]["unit"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_lines_organization_id_budget_id_fkey"
            columns: ["organization_id", "budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "budget_lines_organization_id_change_order_id_fkey"
            columns: ["organization_id", "change_order_id"]
            isOneToOne: false
            referencedRelation: "change_orders"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "budget_lines_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "budget_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          contract_total_cents: number
          created_at: string
          created_by: string | null
          estimate_id: string
          id: string
          job_id: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contract_total_cents: number
          created_at?: string
          created_by?: string | null
          estimate_id: string
          id?: string
          job_id: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          contract_total_cents?: number
          created_at?: string
          created_by?: string | null
          estimate_id?: string
          id?: string
          job_id?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budgets_organization_id_estimate_id_fkey"
            columns: ["organization_id", "estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "budgets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      catalog_items: {
        Row: {
          active: boolean
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          coverage_sqft_per_unit: number | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          markup_bp: number
          name: string
          organization_id: string
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          coverage_sqft_per_unit?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          markup_bp?: number
          name: string
          organization_id: string
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          coverage_sqft_per_unit?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          markup_bp?: number
          name?: string
          organization_id?: string
          taxable?: boolean
          unit?: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_items_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "catalog_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      change_order_lines: {
        Row: {
          catalog_item_id: string | null
          change_order_id: string
          cost_cents: number
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          description: string
          id: string
          manual_qty: number | null
          markup_bp: number
          organization_id: string
          price_cents: number
          qty: number
          qty_mode: string
          sort_order: number
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
          unit_price_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          catalog_item_id?: string | null
          change_order_id: string
          cost_cents?: number
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          manual_qty?: number | null
          markup_bp?: number
          organization_id: string
          price_cents?: number
          qty?: number
          qty_mode?: string
          sort_order?: number
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          unit_price_cents?: number
          updated_at?: string
        }
        Update: {
          catalog_item_id?: string | null
          change_order_id?: string
          cost_cents?: number
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          manual_qty?: number | null
          markup_bp?: number
          organization_id?: string
          price_cents?: number
          qty?: number
          qty_mode?: string
          sort_order?: number
          taxable?: boolean
          unit?: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          unit_price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "change_order_lines_organization_id_catalog_item_id_fkey"
            columns: ["organization_id", "catalog_item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "change_order_lines_organization_id_change_order_id_fkey"
            columns: ["organization_id", "change_order_id"]
            isOneToOne: false
            referencedRelation: "change_orders"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "change_order_lines_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "change_order_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      change_orders: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          document_hash: string | null
          expires_at: string | null
          id: string
          job_id: string
          language: string
          number: string
          organization_id: string
          public_token_hash: string | null
          signed_pdf_path: string | null
          snapshot: Json | null
          status: Database["public"]["Enums"]["co_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          document_hash?: string | null
          expires_at?: string | null
          id?: string
          job_id: string
          language?: string
          number: string
          organization_id: string
          public_token_hash?: string | null
          signed_pdf_path?: string | null
          snapshot?: Json | null
          status?: Database["public"]["Enums"]["co_status"]
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          document_hash?: string | null
          expires_at?: string | null
          id?: string
          job_id?: string
          language?: string
          number?: string
          organization_id?: string
          public_token_hash?: string | null
          signed_pdf_path?: string | null
          snapshot?: Json | null
          status?: Database["public"]["Enums"]["co_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "change_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "change_orders_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      contact_compliance_documents: {
        Row: {
          business_name: string | null
          contact_id: string
          coverage: Database["public"]["Enums"]["coi_coverage"] | null
          created_at: string
          created_by: string | null
          expires_on: string | null
          id: string
          insurer: string | null
          kind: Database["public"]["Enums"]["compliance_kind"]
          legal_name: string | null
          limit_cents: number | null
          organization_id: string
          policy_number: string | null
          received_on: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          signed_on: string | null
          source: Database["public"]["Enums"]["compliance_source"]
          status: Database["public"]["Enums"]["compliance_status"]
          storage_path: string
          tax_classification:
            | Database["public"]["Enums"]["tax_classification"]
            | null
          tin_last4: string | null
          tin_type: Database["public"]["Enums"]["tin_type"] | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_name?: string | null
          contact_id: string
          coverage?: Database["public"]["Enums"]["coi_coverage"] | null
          created_at?: string
          created_by?: string | null
          expires_on?: string | null
          id?: string
          insurer?: string | null
          kind: Database["public"]["Enums"]["compliance_kind"]
          legal_name?: string | null
          limit_cents?: number | null
          organization_id: string
          policy_number?: string | null
          received_on: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          signed_on?: string | null
          source?: Database["public"]["Enums"]["compliance_source"]
          status?: Database["public"]["Enums"]["compliance_status"]
          storage_path: string
          tax_classification?:
            | Database["public"]["Enums"]["tax_classification"]
            | null
          tin_last4?: string | null
          tin_type?: Database["public"]["Enums"]["tin_type"] | null
          updated_at?: string
        }
        Update: {
          business_name?: string | null
          contact_id?: string
          coverage?: Database["public"]["Enums"]["coi_coverage"] | null
          created_at?: string
          created_by?: string | null
          expires_on?: string | null
          id?: string
          insurer?: string | null
          kind?: Database["public"]["Enums"]["compliance_kind"]
          legal_name?: string | null
          limit_cents?: number | null
          organization_id?: string
          policy_number?: string | null
          received_on?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          signed_on?: string | null
          source?: Database["public"]["Enums"]["compliance_source"]
          status?: Database["public"]["Enums"]["compliance_status"]
          storage_path?: string
          tax_classification?:
            | Database["public"]["Enums"]["tax_classification"]
            | null
          tin_last4?: string | null
          tin_type?: Database["public"]["Enums"]["tin_type"] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_compliance_documents_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "contact_compliance_documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_compliance_documents_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          city: string | null
          company_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          name: string
          notes: string | null
          organization_id: string
          phone: string | null
          state: string | null
          type: Database["public"]["Enums"]["contact_type"]
          updated_at: string
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          organization_id: string
          phone?: string | null
          state?: string | null
          type?: Database["public"]["Enums"]["contact_type"]
          updated_at?: string
          zip?: string | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          organization_id?: string
          phone?: string | null
          state?: string | null
          type?: Database["public"]["Enums"]["contact_type"]
          updated_at?: string
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cost_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cost_codes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_logs: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          created_by: string | null
          id: string
          job_id: string
          log_date: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          job_id: string
          log_date?: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          job_id?: string
          log_date?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_logs_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      document_counters: {
        Row: {
          created_at: string
          created_by: string | null
          kind: string
          next_value: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          kind: string
          next_value?: number
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          kind?: string
          next_value?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_counters_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_areas: {
        Row: {
          created_at: string
          created_by: string | null
          estimate_id: string
          id: string
          length_ft: number | null
          name: string
          organization_id: string
          sort_order: number
          sqft: number | null
          updated_at: string
          waste_bp: number
          width_ft: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          estimate_id: string
          id?: string
          length_ft?: number | null
          name: string
          organization_id: string
          sort_order?: number
          sqft?: number | null
          updated_at?: string
          waste_bp?: number
          width_ft?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          estimate_id?: string
          id?: string
          length_ft?: number | null
          name?: string
          organization_id?: string
          sort_order?: number
          sqft?: number | null
          updated_at?: string
          waste_bp?: number
          width_ft?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "estimate_areas_organization_id_estimate_id_fkey"
            columns: ["organization_id", "estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "estimate_areas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_lines: {
        Row: {
          area_id: string | null
          catalog_item_id: string | null
          cost_cents: number
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          description: string
          estimate_id: string
          id: string
          manual_qty: number | null
          markup_bp: number
          organization_id: string
          price_cents: number
          qty: number
          qty_mode: string
          sort_order: number
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
          unit_price_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          catalog_item_id?: string | null
          cost_cents?: number
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description: string
          estimate_id: string
          id?: string
          manual_qty?: number | null
          markup_bp?: number
          organization_id: string
          price_cents?: number
          qty?: number
          qty_mode: string
          sort_order?: number
          taxable: boolean
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          unit_price_cents?: number
          updated_at?: string
        }
        Update: {
          area_id?: string | null
          catalog_item_id?: string | null
          cost_cents?: number
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description?: string
          estimate_id?: string
          id?: string
          manual_qty?: number | null
          markup_bp?: number
          organization_id?: string
          price_cents?: number
          qty?: number
          qty_mode?: string
          sort_order?: number
          taxable?: boolean
          unit?: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          unit_price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "estimate_lines_organization_id_catalog_item_id_fkey"
            columns: ["organization_id", "catalog_item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "estimate_lines_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "estimate_lines_organization_id_estimate_id_area_id_fkey"
            columns: ["organization_id", "estimate_id", "area_id"]
            isOneToOne: false
            referencedRelation: "estimate_areas"
            referencedColumns: ["organization_id", "estimate_id", "id"]
          },
          {
            foreignKeyName: "estimate_lines_organization_id_estimate_id_fkey"
            columns: ["organization_id", "estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "estimate_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      estimates: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          job_id: string
          notes: string | null
          number: string
          organization_id: string
          status: Database["public"]["Enums"]["estimate_status"]
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          job_id: string
          notes?: string | null
          number: string
          organization_id: string
          status?: Database["public"]["Enums"]["estimate_status"]
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          job_id?: string
          notes?: string | null
          number?: string
          organization_id?: string
          status?: Database["public"]["Enums"]["estimate_status"]
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "estimates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estimates_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      files: {
        Row: {
          created_at: string
          created_by: string | null
          daily_log_id: string | null
          id: string
          job_id: string
          mime_type: string
          organization_id: string
          size_bytes: number
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          daily_log_id?: string | null
          id?: string
          job_id: string
          mime_type: string
          organization_id: string
          size_bytes: number
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          daily_log_id?: string | null
          id?: string
          job_id?: string
          mime_type?: string
          organization_id?: string
          size_bytes?: number
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "files_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "files_organization_id_job_id_daily_log_id_fkey"
            columns: ["organization_id", "job_id", "daily_log_id"]
            isOneToOne: false
            referencedRelation: "daily_logs"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "files_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      invoice_lines: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          description: string
          id: string
          invoice_id: string
          organization_id: string
          qty: number
          sort_order: number
          unit: Database["public"]["Enums"]["unit"]
          unit_price_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          invoice_id: string
          organization_id: string
          qty?: number
          sort_order?: number
          unit?: Database["public"]["Enums"]["unit"]
          unit_price_cents: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          invoice_id?: string
          organization_id?: string
          qty?: number
          sort_order?: number
          unit?: Database["public"]["Enums"]["unit"]
          unit_price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_lines_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      invoices: {
        Row: {
          change_order_id: string | null
          created_at: string
          created_by: string | null
          due_date: string | null
          id: string
          issue_date: string
          job_id: string
          kind: Database["public"]["Enums"]["invoice_kind"]
          language: string
          number: string
          organization_id: string
          paid_cents: number
          public_token_hash: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents: number
          tax_cents: number
          token_expires_at: string | null
          total_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          change_order_id?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          issue_date?: string
          job_id: string
          kind: Database["public"]["Enums"]["invoice_kind"]
          language?: string
          number: string
          organization_id: string
          paid_cents?: number
          public_token_hash?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents?: number
          tax_cents?: number
          token_expires_at?: string | null
          total_cents?: number
          updated_at?: string
        }
        Update: {
          change_order_id?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          issue_date?: string
          job_id?: string
          kind?: Database["public"]["Enums"]["invoice_kind"]
          language?: string
          number?: string
          organization_id?: string
          paid_cents?: number
          public_token_hash?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents?: number
          tax_cents?: number
          token_expires_at?: string | null
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_organization_id_job_id_change_order_id_fkey"
            columns: ["organization_id", "job_id", "change_order_id"]
            isOneToOne: false
            referencedRelation: "change_orders"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "invoices_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      job_expenses: {
        Row: {
          amount_cents: number
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          description: string
          id: string
          job_id: string
          organization_id: string
          receipt_file_id: string | null
          spent_on: string
          updated_at: string
          vendor_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          job_id: string
          organization_id: string
          receipt_file_id?: string | null
          spent_on: string
          updated_at?: string
          vendor_id?: string | null
        }
        Update: {
          amount_cents?: number
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          job_id?: string
          organization_id?: string
          receipt_file_id?: string | null
          spent_on?: string
          updated_at?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_expenses_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "job_expenses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_expenses_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "job_expenses_organization_id_job_id_receipt_file_id_fkey"
            columns: ["organization_id", "job_id", "receipt_file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "job_expenses_organization_id_vendor_id_fkey"
            columns: ["organization_id", "vendor_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      jobs: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          city: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          deposit_bp: number
          end_date: string | null
          hired_by_name: string | null
          id: string
          name: string
          organization_id: string
          property_city: string | null
          property_county: string | null
          property_legal_description: string | null
          property_owner_name: string | null
          start_date: string | null
          state: string | null
          status: Database["public"]["Enums"]["job_status"]
          updated_at: string
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deposit_bp: number
          end_date?: string | null
          hired_by_name?: string | null
          id?: string
          name: string
          organization_id: string
          property_city?: string | null
          property_county?: string | null
          property_legal_description?: string | null
          property_owner_name?: string | null
          start_date?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          updated_at?: string
          zip?: string | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deposit_bp?: number
          end_date?: string | null
          hired_by_name?: string | null
          id?: string
          name?: string
          organization_id?: string
          property_city?: string | null
          property_county?: string | null
          property_legal_description?: string | null
          property_owner_name?: string | null
          start_date?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          updated_at?: string
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "jobs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lien_waivers: {
        Row: {
          amount_cents: number
          bill_payment_id: string | null
          city: string
          contact_id: string | null
          contractor_name: string
          county: string
          created_at: string
          created_by: string | null
          direction: Database["public"]["Enums"]["waiver_direction"]
          document_hash: string | null
          form: Database["public"]["Enums"]["waiver_form"]
          form_text_version: string
          id: string
          job_id: string
          organization_id: string
          owner_name: string
          payment_id: string | null
          project_title: string
          property_county: string
          property_description: string
          signature_path: string | null
          signed_at: string | null
          signed_pdf_path: string | null
          signer_address: string | null
          signer_company: string | null
          signer_name: string | null
          status: Database["public"]["Enums"]["waiver_status"]
          through_date: string | null
          updated_at: string
          upload_file_id: string | null
          work_description: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          bill_payment_id?: string | null
          city?: string
          contact_id?: string | null
          contractor_name?: string
          county?: string
          created_at?: string
          created_by?: string | null
          direction: Database["public"]["Enums"]["waiver_direction"]
          document_hash?: string | null
          form: Database["public"]["Enums"]["waiver_form"]
          form_text_version?: string
          id?: string
          job_id: string
          organization_id: string
          owner_name?: string
          payment_id?: string | null
          project_title?: string
          property_county?: string
          property_description?: string
          signature_path?: string | null
          signed_at?: string | null
          signed_pdf_path?: string | null
          signer_address?: string | null
          signer_company?: string | null
          signer_name?: string | null
          status?: Database["public"]["Enums"]["waiver_status"]
          through_date?: string | null
          updated_at?: string
          upload_file_id?: string | null
          work_description?: string
        }
        Update: {
          amount_cents?: number
          bill_payment_id?: string | null
          city?: string
          contact_id?: string | null
          contractor_name?: string
          county?: string
          created_at?: string
          created_by?: string | null
          direction?: Database["public"]["Enums"]["waiver_direction"]
          document_hash?: string | null
          form?: Database["public"]["Enums"]["waiver_form"]
          form_text_version?: string
          id?: string
          job_id?: string
          organization_id?: string
          owner_name?: string
          payment_id?: string | null
          project_title?: string
          property_county?: string
          property_description?: string
          signature_path?: string | null
          signed_at?: string | null
          signed_pdf_path?: string | null
          signer_address?: string | null
          signer_company?: string | null
          signer_name?: string | null
          status?: Database["public"]["Enums"]["waiver_status"]
          through_date?: string | null
          updated_at?: string
          upload_file_id?: string | null
          work_description?: string
        }
        Relationships: [
          {
            foreignKeyName: "lien_waivers_organization_id_bill_payment_id_fkey"
            columns: ["organization_id", "bill_payment_id"]
            isOneToOne: false
            referencedRelation: "bill_payments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "lien_waivers_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "lien_waivers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lien_waivers_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "lien_waivers_organization_id_job_id_upload_file_id_fkey"
            columns: ["organization_id", "job_id", "upload_file_id"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "lien_waivers_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          address: string | null
          created_at: string
          created_by: string | null
          default_deposit_bp: number
          document_language: string
          id: string
          license_number: string | null
          logo_path: string | null
          name: string
          payment_instructions: string | null
          phone: string | null
          proposal_terms: string | null
          proposal_valid_days: number
          sales_tax_bp: number
          sales_tax_enabled: boolean
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          default_deposit_bp?: number
          document_language?: string
          id?: string
          license_number?: string | null
          logo_path?: string | null
          name: string
          payment_instructions?: string | null
          phone?: string | null
          proposal_terms?: string | null
          proposal_valid_days?: number
          sales_tax_bp?: number
          sales_tax_enabled?: boolean
          timezone?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          default_deposit_bp?: number
          document_language?: string
          id?: string
          license_number?: string | null
          logo_path?: string | null
          name?: string
          payment_instructions?: string | null
          phone?: string | null
          proposal_terms?: string | null
          proposal_valid_days?: number
          sales_tax_bp?: number
          sales_tax_enabled?: boolean
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          id: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          organization_id: string
          paid_on: string
          reference: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          organization_id: string
          paid_on?: string
          reference?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          organization_id?: string
          paid_on?: string
          reference?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          locale: string
          must_change_password: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          locale?: string
          must_change_password?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          locale?: string
          must_change_password?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      proposals: {
        Row: {
          created_at: string
          created_by: string | null
          document_hash: string
          estimate_id: string
          expires_at: string
          id: string
          job_id: string
          language: string
          number: string
          organization_id: string
          public_token_hash: string
          signed_pdf_path: string | null
          snapshot: NonNullable<Json>
          status: Database["public"]["Enums"]["proposal_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_hash: string
          estimate_id: string
          expires_at: string
          id?: string
          job_id: string
          language?: string
          number: string
          organization_id: string
          public_token_hash: string
          signed_pdf_path?: string | null
          snapshot: NonNullable<Json>
          status?: Database["public"]["Enums"]["proposal_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_hash?: string
          estimate_id?: string
          expires_at?: string
          id?: string
          job_id?: string
          language?: string
          number?: string
          organization_id?: string
          public_token_hash?: string
          signed_pdf_path?: string | null
          snapshot?: NonNullable<Json>
          status?: Database["public"]["Enums"]["proposal_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_organization_id_job_id_estimate_id_fkey"
            columns: ["organization_id", "job_id", "estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["organization_id", "job_id", "id"]
          },
          {
            foreignKeyName: "proposals_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      purchase_order_lines: {
        Row: {
          amount_cents: number
          budget_line_id: string | null
          cost_code_id: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at: string
          created_by: string | null
          description: string
          id: string
          organization_id: string
          purchase_order_id: string
          qty: number
          sort_order: number
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number
          budget_line_id?: string | null
          cost_code_id?: string | null
          cost_type: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          organization_id: string
          purchase_order_id: string
          qty?: number
          sort_order?: number
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          budget_line_id?: string | null
          cost_code_id?: string | null
          cost_type?: Database["public"]["Enums"]["cost_type"]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          organization_id?: string
          purchase_order_id?: string
          qty?: number
          sort_order?: number
          unit?: Database["public"]["Enums"]["unit"]
          unit_cost_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_lines_organization_id_budget_line_id_fkey"
            columns: ["organization_id", "budget_line_id"]
            isOneToOne: false
            referencedRelation: "budget_lines"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "purchase_order_lines_organization_id_cost_code_id_fkey"
            columns: ["organization_id", "cost_code_id"]
            isOneToOne: false
            referencedRelation: "cost_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "purchase_order_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_organization_id_purchase_order_id_fkey"
            columns: ["organization_id", "purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          accepted_at: string | null
          accepted_by_name: string | null
          contact_id: string
          created_at: string
          created_by: string | null
          document_hash: string | null
          id: string
          issued_on: string | null
          job_id: string
          kind: Database["public"]["Enums"]["po_kind"]
          language: string
          number: string
          organization_id: string
          scope: string | null
          snapshot: Json | null
          status: Database["public"]["Enums"]["po_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by_name?: string | null
          contact_id: string
          created_at?: string
          created_by?: string | null
          document_hash?: string | null
          id?: string
          issued_on?: string | null
          job_id: string
          kind?: Database["public"]["Enums"]["po_kind"]
          language?: string
          number: string
          organization_id: string
          scope?: string | null
          snapshot?: Json | null
          status?: Database["public"]["Enums"]["po_status"]
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by_name?: string | null
          contact_id?: string
          created_at?: string
          created_by?: string | null
          document_hash?: string | null
          id?: string
          issued_on?: string | null
          job_id?: string
          kind?: Database["public"]["Enums"]["po_kind"]
          language?: string
          number?: string
          organization_id?: string
          scope?: string | null
          snapshot?: Json | null
          status?: Database["public"]["Enums"]["po_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "purchase_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      signatures: {
        Row: {
          action: string
          consent: boolean
          created_at: string
          created_by: string | null
          decline_reason: string | null
          document_hash: string
          document_id: string
          document_type: string
          id: string
          ip: string | null
          organization_id: string
          signature_path: string | null
          signed_at: string
          signer_name: string
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          consent: boolean
          created_at?: string
          created_by?: string | null
          decline_reason?: string | null
          document_hash: string
          document_id: string
          document_type: string
          id?: string
          ip?: string | null
          organization_id: string
          signature_path?: string | null
          signed_at?: string
          signer_name: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          consent?: boolean
          created_at?: string
          created_by?: string | null
          decline_reason?: string | null
          document_hash?: string
          document_id?: string
          document_type?: string
          id?: string
          ip?: string | null
          organization_id?: string
          signature_path?: string | null
          signed_at?: string
          signer_name?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signatures_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_contact_id: string | null
          assignee_user_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string | null
          due_on: string | null
          id: string
          job_id: string
          notes: string | null
          organization_id: string
          sort_order: number
          start_on: string | null
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee_contact_id?: string | null
          assignee_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          job_id: string
          notes?: string | null
          organization_id: string
          sort_order?: number
          start_on?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assignee_contact_id?: string | null
          assignee_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          job_id?: string
          notes?: string | null
          organization_id?: string
          sort_order?: number
          start_on?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_assignee_contact_id_fkey"
            columns: ["organization_id", "assignee_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "tasks_organization_id_assignee_user_id_fkey"
            columns: ["organization_id", "assignee_user_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      time_entries: {
        Row: {
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          created_by: string | null
          edit_reason: string | null
          edited_at: string | null
          edited_by: string | null
          id: string
          in_accuracy_m: number | null
          in_lat: number | null
          in_lng: number | null
          in_location_status: Database["public"]["Enums"]["location_status"]
          job_id: string
          notes: string | null
          organization_id: string
          out_accuracy_m: number | null
          out_lat: number | null
          out_lng: number | null
          out_location_status:
            | Database["public"]["Enums"]["location_status"]
            | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clock_in_at?: string
          clock_out_at?: string | null
          created_at?: string
          created_by?: string | null
          edit_reason?: string | null
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          in_accuracy_m?: number | null
          in_lat?: number | null
          in_lng?: number | null
          in_location_status: Database["public"]["Enums"]["location_status"]
          job_id: string
          notes?: string | null
          organization_id: string
          out_accuracy_m?: number | null
          out_lat?: number | null
          out_lng?: number | null
          out_location_status?:
            | Database["public"]["Enums"]["location_status"]
            | null
          updated_at?: string
          user_id: string
        }
        Update: {
          clock_in_at?: string
          clock_out_at?: string | null
          created_at?: string
          created_by?: string | null
          edit_reason?: string | null
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          in_accuracy_m?: number | null
          in_lat?: number | null
          in_lng?: number | null
          in_location_status?: Database["public"]["Enums"]["location_status"]
          job_id?: string
          notes?: string | null
          organization_id?: string
          out_accuracy_m?: number | null
          out_lat?: number | null
          out_lng?: number | null
          out_location_status?:
            | Database["public"]["Enums"]["location_status"]
            | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_entries_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "time_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_portal_links: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          last_used_at: string | null
          organization_id: string
          revoked_at: string | null
          token_hash: string
          updated_at: string
          upload_bytes: number
          upload_count: number
          upload_day: string | null
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          last_used_at?: string | null
          organization_id: string
          revoked_at?: string | null
          token_hash: string
          updated_at?: string
          upload_bytes?: number
          upload_count?: number
          upload_day?: string | null
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          last_used_at?: string | null
          organization_id?: string
          revoked_at?: string | null
          token_hash?: string
          updated_at?: string
          upload_bytes?: number
          upload_count?: number
          upload_day?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_portal_links_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "vendor_portal_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      job_contract_totals: {
        Row: {
          change_orders_cents: number | null
          job_id: string | null
          organization_id: string | null
          original_cents: number | null
          revised_cents: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "budgets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_organization_id_job_id_fkey"
            columns: ["organization_id", "job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
    }
    Functions: {
      accept_change_order: {
        Args: {
          p_ip: string
          p_signature_path: string
          p_signer_name: string
          p_token_hash: string
          p_user_agent: string
        }
        Returns: Json
      }
      accept_proposal: {
        Args: {
          p_ip: string
          p_signature_path: string
          p_signer_name: string
          p_token_hash: string
          p_user_agent: string
        }
        Returns: Json
      }
      accept_purchase_order: {
        Args: {
          p_contact: string
          p_ip: string
          p_po: string
          p_signature_path: string
          p_signer_name: string
          p_user_agent: string
        }
        Returns: Json
      }
      catalog_cost_items: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          cost_code_id: string
          cost_type: Database["public"]["Enums"]["cost_type"]
          id: string
          name: string
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
        }[]
      }
      clock_in: {
        Args: {
          p_accuracy: number
          p_job: string
          p_lat: number
          p_lng: number
          p_status: Database["public"]["Enums"]["location_status"]
        }
        Returns: string
      }
      clock_out: {
        Args: {
          p_accuracy: number
          p_lat: number
          p_lng: number
          p_status: Database["public"]["Enums"]["location_status"]
        }
        Returns: string
      }
      compliance_file_path: { Args: { p_id: string }; Returns: string }
      create_final_invoice: {
        Args: { p_job: string; p_org: string }
        Returns: string
      }
      create_organization: { Args: { p_name: string }; Returns: string }
      decline_change_order: {
        Args: {
          p_ip: string
          p_reason: string
          p_signer_name: string
          p_token_hash: string
          p_user_agent: string
        }
        Returns: Json
      }
      decline_proposal: {
        Args: {
          p_ip: string
          p_reason: string
          p_signer_name: string
          p_token_hash: string
          p_user_agent: string
        }
        Returns: Json
      }
      decline_purchase_order: {
        Args: {
          p_contact: string
          p_ip: string
          p_po: string
          p_reason: string
          p_signer_name: string
          p_user_agent: string
        }
        Returns: Json
      }
      delete_bill_payment: { Args: { p_id: string }; Returns: undefined }
      discard_receipt: {
        Args: { p_file: string; p_job: string; p_org: string }
        Returns: string
      }
      duplicate_estimate: { Args: { p_estimate: string }; Returns: string }
      edit_time_entry: {
        Args: { p_id: string; p_in: string; p_out: string; p_reason: string }
        Returns: undefined
      }
      issue_portal_link: {
        Args: { p_contact: string; p_token_hash: string }
        Returns: string
      }
      issue_proposal: {
        Args: {
          p_document_hash: string
          p_estimate: string
          p_expires_at: string
          p_snapshot: Json
          p_token_hash: string
        }
        Returns: string
      }
      job_cost_budget: {
        Args: { p_job: string }
        Returns: {
          budget_line_id: string
          cost_cents: number
          cost_code_id: string
          cost_type: Database["public"]["Enums"]["cost_type"]
          description: string
          qty: number
          unit: Database["public"]["Enums"]["unit"]
          unit_cost_cents: number
        }[]
      }
      lines_hash: { Args: { p_lines: Json }; Returns: string }
      member_names: {
        Args: { p_org: string }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      next_document_number: {
        Args: { p_kind: string; p_org: string }
        Returns: string
      }
      portal_upload_allowed: {
        Args: { p_bytes: number; p_link: string }
        Returns: boolean
      }
      resolve_portal_link: { Args: { p_token_hash: string }; Returns: Json }
      revoke_portal_link: { Args: { p_contact: string }; Returns: undefined }
      seed_organization_defaults: {
        Args: { p_org: string }
        Returns: undefined
      }
      send_purchase_order: {
        Args: { p_hash: string; p_po: string; p_snapshot: Json }
        Returns: undefined
      }
      sign_incoming_waiver: {
        Args: {
          p_contact: string
          p_hash: string
          p_id: string
          p_ip: string
          p_signature_path: string
          p_signer_name: string
          p_user_agent: string
        }
        Returns: Json
      }
      sign_outgoing_waiver: {
        Args: {
          p_hash: string
          p_id: string
          p_signature_path: string
          p_signer_name: string
        }
        Returns: undefined
      }
      sub_payable_on: {
        Args: { p_contact: string; p_date: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "owner" | "admin" | "pm" | "field" | "accounting"
      bill_source: "internal" | "portal"
      bill_status:
        | "submitted"
        | "approved"
        | "rejected"
        | "partially_paid"
        | "paid"
        | "void"
      co_status: "draft" | "sent" | "accepted" | "declined" | "revoked"
      coi_coverage: "general_liability" | "workers_comp" | "auto" | "umbrella"
      compliance_kind: "w9" | "coi"
      compliance_source: "internal" | "portal"
      compliance_status: "pending_review" | "accepted" | "rejected"
      contact_type: "lead" | "customer" | "sub" | "vendor"
      cost_type: "material" | "labor" | "subcontractor" | "equipment" | "other"
      estimate_status: "draft" | "sent" | "approved" | "rejected"
      invoice_kind: "deposit" | "final" | "change_order"
      invoice_status: "draft" | "sent" | "partially_paid" | "paid" | "void"
      job_status:
        | "lead"
        | "estimating"
        | "sold"
        | "in_progress"
        | "complete"
        | "warranty"
        | "lost"
      location_status: "ok" | "denied" | "unavailable"
      payment_method: "check" | "zelle" | "ach" | "cash" | "card" | "other"
      po_kind: "purchase_order" | "work_order"
      po_status: "draft" | "sent" | "accepted" | "declined" | "void" | "closed"
      proposal_status: "sent" | "accepted" | "declined" | "revoked" | "expired"
      task_status: "todo" | "in_progress" | "done"
      tax_classification:
        | "individual"
        | "c_corp"
        | "s_corp"
        | "partnership"
        | "llc_c"
        | "llc_s"
        | "llc_p"
        | "other"
      tin_type: "ssn" | "ein"
      unit: "sqft" | "lf" | "each" | "box" | "hour"
      waiver_direction: "outgoing" | "incoming"
      waiver_form: "interim" | "final"
      waiver_status: "draft" | "requested" | "signed" | "void"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["owner", "admin", "pm", "field", "accounting"],
      bill_source: ["internal", "portal"],
      bill_status: [
        "submitted",
        "approved",
        "rejected",
        "partially_paid",
        "paid",
        "void",
      ],
      co_status: ["draft", "sent", "accepted", "declined", "revoked"],
      coi_coverage: ["general_liability", "workers_comp", "auto", "umbrella"],
      compliance_kind: ["w9", "coi"],
      compliance_source: ["internal", "portal"],
      compliance_status: ["pending_review", "accepted", "rejected"],
      contact_type: ["lead", "customer", "sub", "vendor"],
      cost_type: ["material", "labor", "subcontractor", "equipment", "other"],
      estimate_status: ["draft", "sent", "approved", "rejected"],
      invoice_kind: ["deposit", "final", "change_order"],
      invoice_status: ["draft", "sent", "partially_paid", "paid", "void"],
      job_status: [
        "lead",
        "estimating",
        "sold",
        "in_progress",
        "complete",
        "warranty",
        "lost",
      ],
      location_status: ["ok", "denied", "unavailable"],
      payment_method: ["check", "zelle", "ach", "cash", "card", "other"],
      po_kind: ["purchase_order", "work_order"],
      po_status: ["draft", "sent", "accepted", "declined", "void", "closed"],
      proposal_status: ["sent", "accepted", "declined", "revoked", "expired"],
      task_status: ["todo", "in_progress", "done"],
      tax_classification: [
        "individual",
        "c_corp",
        "s_corp",
        "partnership",
        "llc_c",
        "llc_s",
        "llc_p",
        "other",
      ],
      tin_type: ["ssn", "ein"],
      unit: ["sqft", "lf", "each", "box", "hour"],
      waiver_direction: ["outgoing", "incoming"],
      waiver_form: ["interim", "final"],
      waiver_status: ["draft", "requested", "signed", "void"],
    },
  },
} as const
