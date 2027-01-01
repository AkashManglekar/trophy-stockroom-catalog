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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      adjustments: {
        Row: {
          created_at: string | null
          created_by: string | null
          created_by_email: string | null
          id: string
          note: string | null
          product_id: string
          qty: number
          reason: string
          receipt_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          created_by_email?: string | null
          id?: string
          note?: string | null
          product_id: string
          qty: number
          reason: string
          receipt_id?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          created_by_email?: string | null
          id?: string
          note?: string | null
          product_id?: string
          qty?: number
          reason?: string
          receipt_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "adjustments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "adjustments_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          data: NonNullable<Json>
          id: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          data?: NonNullable<Json>
          id?: number
          updated_at?: string | null
        }
        Update: {
          data?: NonNullable<Json>
          id?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      bill_drafts: {
        Row: {
          bill_date: string | null
          bill_no: string | null
          created_at: string
          created_by: string
          created_by_email: string | null
          data: NonNullable<Json>
          id: string
          line_count: number
          note: string | null
          updated_at: string
          updated_by_email: string | null
          value: number | null
          vendor_name: string | null
        }
        ComputedFields: never
        Insert: {
          bill_date?: string | null
          bill_no?: string | null
          created_at?: string
          created_by?: string
          created_by_email?: string | null
          data: NonNullable<Json>
          id?: string
          line_count?: number
          note?: string | null
          updated_at?: string
          updated_by_email?: string | null
          value?: number | null
          vendor_name?: string | null
        }
        Update: {
          bill_date?: string | null
          bill_no?: string | null
          created_at?: string
          created_by?: string
          created_by_email?: string | null
          data?: NonNullable<Json>
          id?: string
          line_count?: number
          note?: string | null
          updated_at?: string
          updated_by_email?: string | null
          value?: number | null
          vendor_name?: string | null
        }
        Relationships: []
      }
      bill_payments: {
        Row: {
          amount: number
          created_at: string
          created_by_email: string | null
          id: string
          mode: string | null
          note: string | null
          paid_on: string
          receipt_id: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by_email?: string | null
          id?: string
          mode?: string | null
          note?: string | null
          paid_on?: string
          receipt_id: string
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by_email?: string | null
          id?: string
          mode?: string | null
          note?: string | null
          paid_on?: string
          receipt_id?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bill_payments_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_submissions: {
        Row: {
          bill_date: string | null
          bill_no: string | null
          bill_total: number | null
          created_at: string
          draft: NonNullable<Json>
          id: string
          line_count: number | null
          new_codes: number | null
          payload: NonNullable<Json>
          receipt_id: string | null
          receipt_type: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by_email: string | null
          status: string
          submitted_by: string | null
          submitted_by_email: string | null
          units: number | null
          value: number | null
          vendor_id: string | null
          vendor_name: string | null
        }
        ComputedFields: never
        Insert: {
          bill_date?: string | null
          bill_no?: string | null
          bill_total?: number | null
          created_at?: string
          draft: NonNullable<Json>
          id?: string
          line_count?: number | null
          new_codes?: number | null
          payload: NonNullable<Json>
          receipt_id?: string | null
          receipt_type: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by_email?: string | null
          status?: string
          submitted_by?: string | null
          submitted_by_email?: string | null
          units?: number | null
          value?: number | null
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Update: {
          bill_date?: string | null
          bill_no?: string | null
          bill_total?: number | null
          created_at?: string
          draft?: NonNullable<Json>
          id?: string
          line_count?: number | null
          new_codes?: number | null
          payload?: NonNullable<Json>
          receipt_id?: string | null
          receipt_type?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by_email?: string | null
          status?: string
          submitted_by?: string | null
          submitted_by_email?: string | null
          units?: number | null
          value?: number | null
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bill_submissions_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_submissions_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      catalogue_likes: {
        Row: {
          code: string
          created_at: string
          visitor: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          visitor: string
        }
        Update: {
          code?: string
          created_at?: string
          visitor?: string
        }
        Relationships: []
      }
      code_counters: {
        Row: {
          next_no: number
          prefix: string
        }
        ComputedFields: never
        Insert: {
          next_no?: number
          prefix: string
        }
        Update: {
          next_no?: number
          prefix?: string
        }
        Relationships: []
      }
      code_lists: {
        Row: {
          code: string
          kind: string
          name: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          code: string
          kind: string
          name: string
          sort?: number
        }
        Update: {
          code?: string
          kind?: string
          name?: string
          sort?: number
        }
        Relationships: []
      }
      design_families: {
        Row: {
          code: string | null
          design_name: string | null
          design_no: number
          div: string
          id: string
          internal: boolean
          mat: string
          name_pending: boolean
          sport: string
          type: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          design_name?: string | null
          design_no: number
          div: string
          id?: string
          internal?: boolean
          mat: string
          name_pending?: boolean
          sport: string
          type: string
        }
        Update: {
          code?: string | null
          design_name?: string | null
          design_no?: number
          div?: string
          id?: string
          internal?: boolean
          mat?: string
          name_pending?: boolean
          sport?: string
          type?: string
        }
        Relationships: []
      }
      divisions: {
        Row: {
          bulk_min_qty: number
          bulk_pct: number
          code: string
          floor_margin: number
          freight_pct: number
          letter: string
          name: string
          packaging: number
          pricing_mode: string
          rounding: number
          sort: number
          target_margin: number
          unlisted: boolean
        }
        ComputedFields: never
        Insert: {
          bulk_min_qty?: number
          bulk_pct?: number
          code: string
          floor_margin?: number
          freight_pct?: number
          letter: string
          name: string
          packaging?: number
          pricing_mode?: string
          rounding?: number
          sort?: number
          target_margin?: number
          unlisted?: boolean
        }
        Update: {
          bulk_min_qty?: number
          bulk_pct?: number
          code?: string
          floor_margin?: number
          freight_pct?: number
          letter?: string
          name?: string
          packaging?: number
          pricing_mode?: string
          rounding?: number
          sort?: number
          target_margin?: number
          unlisted?: boolean
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          end_date: string | null
          expense_date: string
          id: string
          notes: string | null
          paid_via: string | null
          recurrence: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          expense_date?: string
          id?: string
          notes?: string | null
          paid_via?: string | null
          recurrence?: string
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          expense_date?: string
          id?: string
          notes?: string | null
          paid_via?: string | null
          recurrence?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      guide_progress: {
        Row: {
          done_at: string | null
          lesson_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          done_at?: string | null
          lesson_id: string
          user_id: string
        }
        Update: {
          done_at?: string | null
          lesson_id?: string
          user_id?: string
        }
        Relationships: []
      }
      product_drafts: {
        Row: {
          created_at: string
          created_by: string
          created_by_email: string | null
          data: NonNullable<Json>
          id: string
          mode: string
          note: string | null
          photo_paths: string[]
          row_count: number
          title: string | null
          units: number
          updated_at: string
          updated_by_email: string | null
          vendor_codes: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          created_by_email?: string | null
          data: NonNullable<Json>
          id?: string
          mode?: string
          note?: string | null
          photo_paths?: string[]
          row_count?: number
          title?: string | null
          units?: number
          updated_at?: string
          updated_by_email?: string | null
          vendor_codes?: string[]
        }
        Update: {
          created_at?: string
          created_by?: string
          created_by_email?: string | null
          data?: NonNullable<Json>
          id?: string
          mode?: string
          note?: string | null
          photo_paths?: string[]
          row_count?: number
          title?: string | null
          units?: number
          updated_at?: string
          updated_by_email?: string | null
          vendor_codes?: string[]
        }
        Relationships: []
      }
      product_photos: {
        Row: {
          created_at: string | null
          id: string
          is_main: boolean
          path: string | null
          product_id: string
          sort: number
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_main?: boolean
          path?: string | null
          product_id: string
          sort?: number
          url: string
        }
        Update: {
          created_at?: string | null
          id?: string
          is_main?: boolean
          path?: string | null
          product_id?: string
          sort?: number
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_photos_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          alias_codes: string[]
          award_class: string | null
          bulk_min_qty: number | null
          bulk_price: number | null
          code: string
          created_at: string | null
          customisable: boolean | null
          description: string | null
          dim_height: number | null
          dim_note: string | null
          dim_unit: string
          dim_width: number | null
          discount_pct: number | null
          discount_until: string | null
          div: string
          extra_cost: number | null
          family_id: string
          finish: string
          floor_price: number | null
          friendly_name: string
          gst: number | null
          gst_manual: boolean
          id: string
          is_sample: boolean
          landed: number | null
          listed_only: boolean
          location: string | null
          mat: string
          mrp: number | null
          preferred_vendor_id: string | null
          prefix: string
          price_mode: string
          price_on_request: boolean
          price_rule: string | null
          price_value: number | null
          reorder_point: number | null
          sample_piece: boolean
          selling: number | null
          shape: string | null
          size: string
          spec_code: string
          sport: string
          status: string
          stock: number
          type: string
          unit_cost: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          alias_codes?: string[]
          award_class?: string | null
          bulk_min_qty?: number | null
          bulk_price?: number | null
          code: string
          created_at?: string | null
          customisable?: boolean | null
          description?: string | null
          dim_height?: number | null
          dim_note?: string | null
          dim_unit?: string
          dim_width?: number | null
          discount_pct?: number | null
          discount_until?: string | null
          div: string
          extra_cost?: number | null
          family_id: string
          finish?: string
          floor_price?: number | null
          friendly_name: string
          gst?: number | null
          gst_manual?: boolean
          id?: string
          is_sample?: boolean
          landed?: number | null
          listed_only?: boolean
          location?: string | null
          mat: string
          mrp?: number | null
          preferred_vendor_id?: string | null
          prefix: string
          price_mode?: string
          price_on_request?: boolean
          price_rule?: string | null
          price_value?: number | null
          reorder_point?: number | null
          sample_piece?: boolean
          selling?: number | null
          shape?: string | null
          size?: string
          spec_code: string
          sport: string
          status?: string
          stock?: number
          type: string
          unit_cost?: number | null
          updated_at?: string | null
        }
        Update: {
          alias_codes?: string[]
          award_class?: string | null
          bulk_min_qty?: number | null
          bulk_price?: number | null
          code?: string
          created_at?: string | null
          customisable?: boolean | null
          description?: string | null
          dim_height?: number | null
          dim_note?: string | null
          dim_unit?: string
          dim_width?: number | null
          discount_pct?: number | null
          discount_until?: string | null
          div?: string
          extra_cost?: number | null
          family_id?: string
          finish?: string
          floor_price?: number | null
          friendly_name?: string
          gst?: number | null
          gst_manual?: boolean
          id?: string
          is_sample?: boolean
          landed?: number | null
          listed_only?: boolean
          location?: string | null
          mat?: string
          mrp?: number | null
          preferred_vendor_id?: string | null
          prefix?: string
          price_mode?: string
          price_on_request?: boolean
          price_rule?: string | null
          price_value?: number | null
          reorder_point?: number | null
          sample_piece?: boolean
          selling?: number | null
          shape?: string | null
          size?: string
          spec_code?: string
          sport?: string
          status?: string
          stock?: number
          type?: string
          unit_cost?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "design_families"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_preferred_vendor_id_fkey"
            columns: ["preferred_vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_requests: {
        Row: {
          city: string | null
          created_at: string
          email: string | null
          est_total: number | null
          handled_by_email: string | null
          id: string
          internal_notes: string | null
          items: NonNullable<Json>
          name: string
          needed_by: string | null
          notes: string | null
          organisation: string | null
          phone: string
          ref: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          created_at?: string
          email?: string | null
          est_total?: number | null
          handled_by_email?: string | null
          id?: string
          internal_notes?: string | null
          items?: NonNullable<Json>
          name: string
          needed_by?: string | null
          notes?: string | null
          organisation?: string | null
          phone: string
          ref?: string
          status?: string
          updated_at?: string
        }
        Update: {
          city?: string | null
          created_at?: string
          email?: string | null
          est_total?: number | null
          handled_by_email?: string | null
          id?: string
          internal_notes?: string | null
          items?: NonNullable<Json>
          name?: string
          needed_by?: string | null
          notes?: string | null
          organisation?: string | null
          phone?: string
          ref?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      receipt_lines: {
        Row: {
          billed_qty: number | null
          created_new: boolean
          description: string | null
          extra_cost: number | null
          gst_rate: number | null
          id: string
          line_no: number
          location: string | null
          product_id: string | null
          receipt_id: string
          received_qty: number
          unit_cost: number | null
          vendor_item_code: string | null
        }
        ComputedFields: never
        Insert: {
          billed_qty?: number | null
          created_new?: boolean
          description?: string | null
          extra_cost?: number | null
          gst_rate?: number | null
          id?: string
          line_no: number
          location?: string | null
          product_id?: string | null
          receipt_id: string
          received_qty?: number
          unit_cost?: number | null
          vendor_item_code?: string | null
        }
        Update: {
          billed_qty?: number | null
          created_new?: boolean
          description?: string | null
          extra_cost?: number | null
          gst_rate?: number | null
          id?: string
          line_no?: number
          location?: string | null
          product_id?: string | null
          receipt_id?: string
          received_qty?: number
          unit_cost?: number | null
          vendor_item_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receipt_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_lines_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          approved_by_email: string | null
          bill_date: string | null
          bill_no: string | null
          bill_total: number | null
          charges: Json | null
          charges_total: number | null
          created_at: string | null
          created_by: string | null
          created_by_email: string | null
          due_date: string | null
          edited_at: string | null
          edited_by_email: string | null
          goods_value: number | null
          gst_breakup: Json | null
          gst_total: number | null
          gst_type: string | null
          id: string
          notes: string | null
          receipt_type: string
          reversed_at: string | null
          reversed_by_email: string | null
          total_cost: number | null
          vendor_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_by_email?: string | null
          bill_date?: string | null
          bill_no?: string | null
          bill_total?: number | null
          charges?: Json | null
          charges_total?: number | null
          created_at?: string | null
          created_by?: string | null
          created_by_email?: string | null
          due_date?: string | null
          edited_at?: string | null
          edited_by_email?: string | null
          goods_value?: number | null
          gst_breakup?: Json | null
          gst_total?: number | null
          gst_type?: string | null
          id?: string
          notes?: string | null
          receipt_type: string
          reversed_at?: string | null
          reversed_by_email?: string | null
          total_cost?: number | null
          vendor_id?: string | null
        }
        Update: {
          approved_by_email?: string | null
          bill_date?: string | null
          bill_no?: string | null
          bill_total?: number | null
          charges?: Json | null
          charges_total?: number | null
          created_at?: string | null
          created_by?: string | null
          created_by_email?: string | null
          due_date?: string | null
          edited_at?: string | null
          edited_by_email?: string | null
          goods_value?: number | null
          gst_breakup?: Json | null
          gst_total?: number | null
          gst_type?: string | null
          id?: string
          notes?: string | null
          receipt_type?: string
          reversed_at?: string | null
          reversed_by_email?: string | null
          total_cost?: number | null
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receipts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      reorder_flags: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_email: string | null
          note: string | null
          product_id: string
          qty: number | null
          state: string
          until: string | null
          vendor_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          note?: string | null
          product_id: string
          qty?: number | null
          state: string
          until?: string | null
          vendor_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          note?: string | null
          product_id?: string
          qty?: number | null
          state?: string
          until?: string | null
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reorder_flags_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reorder_flags_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_costs: {
        Row: {
          amount: number
          category: string
          cost_date: string
          created_at: string
          created_by_email: string | null
          doc_id: string
          doc_kind: string
          id: string
          remark: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          cost_date: string
          created_at?: string
          created_by_email?: string | null
          doc_id: string
          doc_kind?: string
          id?: string
          remark?: string | null
          source: string
        }
        Update: {
          amount?: number
          category?: string
          cost_date?: string
          created_at?: string
          created_by_email?: string | null
          doc_id?: string
          doc_kind?: string
          id?: string
          remark?: string | null
          source?: string
        }
        Relationships: []
      }
      sale_meta: {
        Row: {
          doc_id: string
          doc_kind: string
          entity: string | null
          paid_at: string | null
          paid_by_email: string | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          doc_id: string
          doc_kind?: string
          entity?: string | null
          paid_at?: string | null
          paid_by_email?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          doc_id?: string
          doc_kind?: string
          entity?: string | null
          paid_at?: string | null
          paid_by_email?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      sale_qualifications: {
        Row: {
          auto_note: string | null
          auto_updated_at: string | null
          doc_id: string
          doc_kind: string
          linked_doc: string | null
          qualified_at: string | null
          qualified_by_email: string | null
          reason: string | null
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_note?: string | null
          auto_updated_at?: string | null
          doc_id: string
          doc_kind: string
          linked_doc?: string | null
          qualified_at?: string | null
          qualified_by_email?: string | null
          reason?: string | null
          source: string
          status?: string
          updated_at?: string
        }
        Update: {
          auto_note?: string | null
          auto_updated_at?: string | null
          doc_id?: string
          doc_kind?: string
          linked_doc?: string | null
          qualified_at?: string | null
          qualified_by_email?: string | null
          reason?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      sales_lines: {
        Row: {
          amount: number | null
          applied_qty: number
          customer: string | null
          customer_phone: string | null
          doc_date: string | null
          doc_id: string
          doc_kind: string
          doc_no: string | null
          doc_status: string | null
          gst: number | null
          id: string
          item_name: string | null
          line_key: string
          note: string | null
          product_id: string | null
          qty: number
          qualified: boolean
          rate: number | null
          recorded_by: string | null
          review_status: string
          sku: string | null
          source: string
          split_of: string | null
          stock_mode: string
          updated_at: string
          zoho_doc_id: string | null
          zoho_item_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          applied_qty?: number
          customer?: string | null
          customer_phone?: string | null
          doc_date?: string | null
          doc_id: string
          doc_kind: string
          doc_no?: string | null
          doc_status?: string | null
          gst?: number | null
          id?: string
          item_name?: string | null
          line_key: string
          note?: string | null
          product_id?: string | null
          qty?: number
          qualified?: boolean
          rate?: number | null
          recorded_by?: string | null
          review_status?: string
          sku?: string | null
          source?: string
          split_of?: string | null
          stock_mode?: string
          updated_at?: string
          zoho_doc_id?: string | null
          zoho_item_id?: string | null
        }
        Update: {
          amount?: number | null
          applied_qty?: number
          customer?: string | null
          customer_phone?: string | null
          doc_date?: string | null
          doc_id?: string
          doc_kind?: string
          doc_no?: string | null
          doc_status?: string | null
          gst?: number | null
          id?: string
          item_name?: string | null
          line_key?: string
          note?: string | null
          product_id?: string | null
          qty?: number
          qualified?: boolean
          rate?: number | null
          recorded_by?: string | null
          review_status?: string
          sku?: string | null
          source?: string
          split_of?: string | null
          stock_mode?: string
          updated_at?: string
          zoho_doc_id?: string | null
          zoho_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_lines_split_of_fkey"
            columns: ["split_of"]
            isOneToOne: false
            referencedRelation: "sales_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_issues: {
        Row: {
          created_at: string
          id: string
          issued_by: string | null
          issued_by_email: string | null
          issued_on: string
          issued_to: string
          note: string | null
          phone: string | null
          product_id: string
          purpose: string
          qty: number
          ref: string
          returned_qty: number
          unit_cost: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          issued_by?: string | null
          issued_by_email?: string | null
          issued_on?: string
          issued_to: string
          note?: string | null
          phone?: string | null
          product_id: string
          purpose: string
          qty: number
          ref: string
          returned_qty?: number
          unit_cost?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          issued_by?: string | null
          issued_by_email?: string | null
          issued_on?: string
          issued_to?: string
          note?: string | null
          phone?: string | null
          product_id?: string
          purpose?: string
          qty?: number
          ref?: string
          returned_qty?: number
          unit_cost?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_issues_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      types: {
        Row: {
          code: string
          colour_variants: boolean
          div: string
          gst: number | null
          hsn: string | null
          id: string
          is_service: boolean
          letter: string
          margin_override: number | null
          name: string
          size_unit: string
          uom: string
        }
        ComputedFields: never
        Insert: {
          code: string
          colour_variants?: boolean
          div: string
          gst?: number | null
          hsn?: string | null
          id?: string
          is_service?: boolean
          letter: string
          margin_override?: number | null
          name: string
          size_unit?: string
          uom?: string
        }
        Update: {
          code?: string
          colour_variants?: boolean
          div?: string
          gst?: number | null
          hsn?: string | null
          id?: string
          is_service?: boolean
          letter?: string
          margin_override?: number | null
          name?: string
          size_unit?: string
          uom?: string
        }
        Relationships: [
          {
            foreignKeyName: "types_div_fkey"
            columns: ["div"]
            isOneToOne: false
            referencedRelation: "divisions"
            referencedColumns: ["code"]
          },
        ]
      }
      user_roles: {
        Row: {
          can_publish: boolean
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_publish?: boolean
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          can_publish?: boolean
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendor_codes: {
        Row: {
          description: string | null
          id: string
          last_cost: number | null
          match_key: string
          product_id: string
          updated_at: string | null
          vendor_id: string
          vendor_item_code: string | null
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          id?: string
          last_cost?: number | null
          match_key: string
          product_id: string
          updated_at?: string | null
          vendor_id: string
          vendor_item_code?: string | null
        }
        Update: {
          description?: string | null
          id?: string
          last_cost?: number | null
          match_key?: string
          product_id?: string
          updated_at?: string | null
          vendor_id?: string
          vendor_item_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_codes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_codes_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_notes: {
        Row: {
          body: string | null
          created_at: string
          created_by: string | null
          created_by_email: string | null
          file_name: string | null
          file_path: string | null
          id: string
          kind: string
          mime: string | null
          pinned: boolean
          size_bytes: number | null
          title: string | null
          url: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          kind: string
          mime?: string | null
          pinned?: boolean
          size_bytes?: number | null
          title?: string | null
          url?: string | null
          vendor_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          kind?: string
          mime?: string | null
          pinned?: boolean
          size_bytes?: number | null
          title?: string | null
          url?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_notes_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_reviews: {
        Row: {
          comment: string | null
          created_at: string
          created_by: string | null
          created_by_email: string | null
          delivery: number | null
          id: string
          pricing: number | null
          quality: number | null
          receipt_id: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          delivery?: number | null
          id?: string
          pricing?: number | null
          quality?: number | null
          receipt_id?: string | null
          vendor_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          delivery?: number | null
          id?: string
          pricing?: number | null
          quality?: number | null
          receipt_id?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_reviews_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_reviews_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          bank_account: string | null
          bank_holder: string | null
          bank_name: string | null
          billing_attention: string | null
          city: string | null
          code: string
          company: string | null
          country: string | null
          created_at: string | null
          currency: string | null
          display_name: string
          divisions: string[] | null
          email: string | null
          first_name: string | null
          gst_treatment: string
          gstin: string | null
          id: string
          ifsc: string | null
          is_sample: boolean
          last_name: string | null
          lead_time_days: number | null
          mobile: string | null
          moq: string | null
          msme: string | null
          notes: string | null
          pan: string | null
          payment_terms: string | null
          phone: string | null
          pin: string | null
          quality: number | null
          salutation: string | null
          source_of_supply: string | null
          state: string | null
          status: string
          street1: string | null
          street2: string | null
          updated_at: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          bank_account?: string | null
          bank_holder?: string | null
          bank_name?: string | null
          billing_attention?: string | null
          city?: string | null
          code?: string
          company?: string | null
          country?: string | null
          created_at?: string | null
          currency?: string | null
          display_name: string
          divisions?: string[] | null
          email?: string | null
          first_name?: string | null
          gst_treatment?: string
          gstin?: string | null
          id?: string
          ifsc?: string | null
          is_sample?: boolean
          last_name?: string | null
          lead_time_days?: number | null
          mobile?: string | null
          moq?: string | null
          msme?: string | null
          notes?: string | null
          pan?: string | null
          payment_terms?: string | null
          phone?: string | null
          pin?: string | null
          quality?: number | null
          salutation?: string | null
          source_of_supply?: string | null
          state?: string | null
          status?: string
          street1?: string | null
          street2?: string | null
          updated_at?: string | null
          website?: string | null
        }
        Update: {
          bank_account?: string | null
          bank_holder?: string | null
          bank_name?: string | null
          billing_attention?: string | null
          city?: string | null
          code?: string
          company?: string | null
          country?: string | null
          created_at?: string | null
          currency?: string | null
          display_name?: string
          divisions?: string[] | null
          email?: string | null
          first_name?: string | null
          gst_treatment?: string
          gstin?: string | null
          id?: string
          ifsc?: string | null
          is_sample?: boolean
          last_name?: string | null
          lead_time_days?: number | null
          mobile?: string | null
          moq?: string | null
          msme?: string | null
          notes?: string | null
          pan?: string | null
          payment_terms?: string | null
          phone?: string | null
          pin?: string | null
          quality?: number | null
          salutation?: string | null
          source_of_supply?: string | null
          state?: string | null
          status?: string
          street1?: string | null
          street2?: string | null
          updated_at?: string | null
          website?: string | null
        }
        Relationships: []
      }
      zoho_connection: {
        Row: {
          client_id: string
          client_secret: string
          connected_at: string
          connected_by_email: string | null
          dc: string
          id: number
          org_id: string
          org_name: string | null
          refresh_token: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          client_secret: string
          connected_at?: string
          connected_by_email?: string | null
          dc?: string
          id?: number
          org_id?: string
          org_name?: string | null
          refresh_token: string
        }
        Update: {
          client_id?: string
          client_secret?: string
          connected_at?: string
          connected_by_email?: string | null
          dc?: string
          id?: number
          org_id?: string
          org_name?: string | null
          refresh_token?: string
        }
        Relationships: []
      }
      zoho_exports: {
        Row: {
          created_at: string | null
          created_by_email: string | null
          id: string
          kind: string
          records: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by_email?: string | null
          id?: string
          kind: string
          records?: number | null
        }
        Update: {
          created_at?: string | null
          created_by_email?: string | null
          id?: string
          kind?: string
          records?: number | null
        }
        Relationships: []
      }
      zoho_item_map: {
        Row: {
          created_at: string
          product_id: string
          zoho_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          product_id: string
          zoho_key: string
        }
        Update: {
          created_at?: string
          product_id?: string
          zoho_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "zoho_item_map_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      product_sources: {
        Row: {
          avg_cost: number | null
          bills: number | null
          last_bill: string | null
          last_cost: number | null
          last_date: string | null
          last_extra: number | null
          min_cost: number | null
          product_id: string | null
          received_at: string | null
          units: number | null
          vendor_code: string | null
          vendor_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "receipt_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      active_discount: {
        Args: { p_pct: number; p_until: string }
        Returns: number
      }
      adjust_stock: {
        Args: {
          p_note: string
          p_product: string
          p_qty: number
          p_reason: string
        }
        Returns: undefined
      }
      adjust_stock_bulk: {
        Args: { p_lines: Json; p_note?: string; p_reason: string }
        Returns: number
      }
      adjust_stock_core: {
        Args: {
          p_note: string
          p_product: string
          p_qty: number
          p_reason: string
        }
        Returns: undefined
      }
      apply_sale_line: { Args: { p_line: string }; Returns: number }
      apply_sales: { Args: { p_docs: Json; p_source?: string }; Returns: Json }
      approve_bill: {
        Args: { p_draft?: Json; p_id: string; p_payload?: Json }
        Returns: Json
      }
      can_approve: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_configure: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_contribute: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_edit: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_publish: { Args: Record<PropertyKey, never>; Returns: boolean }
      clear_samples: { Args: Record<PropertyKey, never>; Returns: string[] }
      complete_purchase_details: {
        Args: {
          p_cost: number
          p_date: string
          p_product: string
          p_vendor: string
          p_vendor_code: string
        }
        Returns: Json
      }
      delete_bill: { Args: { p_receipt: string }; Returns: string[] }
      delete_product: { Args: { p_product: string }; Returns: string[] }
      delete_vendor: { Args: { p_vendor: string }; Returns: string }
      edit_variant: {
        Args: {
          p_finish: string
          p_name: string
          p_product: string
          p_size: string
        }
        Returns: undefined
      }
      force_delete_product: { Args: { p_product: string }; Returns: string[] }
      force_delete_vendor: { Args: { p_vendor: string }; Returns: string }
      get_catalogue: {
        Args: Record<PropertyKey, never>
        Returns: {
          added_at: string
          code: string
          description: string
          material: string
          name: string
          photos: string[]
          price: number
          sport: string
          type_name: string
          variants: Json
        }[]
      }
      get_catalogue_logo: { Args: Record<PropertyKey, never>; Returns: string }
      is_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_owner_or_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_stock: {
        Args: {
          p_date?: string
          p_lines: Json
          p_note: string
          p_phone: string
          p_purpose: string
          p_to: string
        }
        Returns: Json
      }
      map_sale_item: {
        Args: { p_key: string; p_product: string }
        Returns: number
      }
      merge_products: {
        Args: { p_from: string; p_into: string }
        Returns: Json
      }
      my_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"]
      }
      next_vendor_code: { Args: Record<PropertyKey, never>; Returns: string }
      owner_email: { Args: Record<PropertyKey, never>; Returns: string }
      qualify_sale_doc: {
        Args: {
          p_doc: string
          p_kind: string
          p_lines: Json
          p_link?: string
          p_reason?: string
          p_source: string
        }
        Returns: number
      }
      receive_stock: { Args: { payload: Json }; Returns: Json }
      receive_stock_core: { Args: { payload: Json }; Returns: Json }
      reclassify_design: {
        Args: {
          p_div: string
          p_family: string
          p_mat: string
          p_sport: string
          p_type: string
        }
        Returns: Json
      }
      reconcile_zoho_line: {
        Args: { p_line: string; p_old_qty: number; p_qstatus: string }
        Returns: boolean
      }
      refresh_product_cost: { Args: { p_product: string }; Returns: undefined }
      refresh_review_status: { Args: { p_line: string }; Returns: undefined }
      reject_bill: {
        Args: { p_id: string; p_note: string }
        Returns: undefined
      }
      remember_zoho_item: {
        Args: { p_item: string; p_product: string }
        Returns: undefined
      }
      rename_family: {
        Args: { p_family: string; p_name: string }
        Returns: undefined
      }
      resolve_sale_product: {
        Args: { p_item_id: string; p_name: string; p_sku: string }
        Returns: string
      }
      return_issue: {
        Args: { p_issue: string; p_note?: string; p_qty: number }
        Returns: undefined
      }
      reverse_receipt: { Args: { p_receipt: string }; Returns: undefined }
      reverse_receipt_core: { Args: { p_receipt: string }; Returns: undefined }
      set_bill_due: {
        Args: { p_due?: string; p_receipt: string }
        Returns: undefined
      }
      set_placeholder_name: { Args: { p_family: string }; Returns: string }
      set_review_status: {
        Args: { p_lines: string[]; p_status: string }
        Returns: number
      }
      set_sale_costs: {
        Args: {
          p_costs: Json
          p_date: string
          p_doc: string
          p_kind: string
          p_source: string
        }
        Returns: number
      }
      set_sale_meta: {
        Args: {
          p_doc: string
          p_entity: string
          p_kind: string
          p_paid: boolean
          p_source: string
        }
        Returns: undefined
      }
      set_vendor_code: {
        Args: {
          p_all_sizes?: boolean
          p_code: string
          p_old: string
          p_product: string
          p_vendor: string
        }
        Returns: number
      }
      size_label: { Args: { p_size: string; p_unit: string }; Returns: string }
      size_tag: { Args: { p_size: string; p_unit: string }; Returns: string }
      split_sale_line: {
        Args: { p_line: string; p_parts: Json }
        Returns: number
      }
      stock_movements_by_month: {
        Args: Record<PropertyKey, never>
        Returns: {
          adjusted: number
          month: string
          product_id: string
          received: number
          sold: number
        }[]
      }
      submit_bill: {
        Args: {
          p_draft: Json
          p_meta: Json
          p_payload: Json
          p_replaces?: string
        }
        Returns: string
      }
      terms_days: { Args: { p_from: string; p_terms: string }; Returns: number }
      unqualify_sale_doc: {
        Args: { p_doc: string; p_kind: string; p_source: string }
        Returns: number
      }
      unsplit_sale_line: { Args: { p_line: string }; Returns: number }
      update_bill: {
        Args: { p_header: Json; p_lines: Json; p_receipt: string }
        Returns: string[]
      }
      variant_sku: {
        Args: {
          p_base: string
          p_finish: string
          p_self?: string
          p_size: string
          p_unit: string
        }
        Returns: string
      }
      vendor_buys_from: { Args: { p_status: string }; Returns: boolean }
      withdraw_bill: { Args: { p_id: string }; Returns: undefined }
    }
    Enums: {
      app_role: "owner" | "admin" | "editor" | "contributor" | "viewer"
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
      app_role: ["owner", "admin", "editor", "contributor", "viewer"],
    },
  },
} as const
