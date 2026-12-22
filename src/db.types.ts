// This file was auto-generated. Do not edit.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      commodity_benchmarks: {
        Row: {
          commodity_key: string
          display_name_en: string
          display_name_fr: string
          id: string
          max_price_xaf: number
          min_price_xaf: number
          region: string
          updated_at: string
        }
        Insert: {
          commodity_key: string
          display_name_en: string
          display_name_fr: string
          id?: string
          max_price_xaf: number
          min_price_xaf: number
          region: string
          updated_at?: string
        }
        Update: {
          commodity_key?: string
          display_name_en?: string
          display_name_fr?: string
          id?: string
          max_price_xaf?: number
          min_price_xaf?: number
          region?: string
          updated_at?: string
        }
        Relationships: []
      }
      commodity_price_bands: {
        Row: {
          commodity_key: string
          display_name_en: string
          display_name_fr: string
          id: string
          max_unit_price_xaf: number
          min_unit_price_xaf: number
          region: string
          standard_unit: string
          updated_at: string
        }
        Insert: {
          commodity_key: string
          display_name_en: string
          display_name_fr: string
          id?: string
          max_unit_price_xaf: number
          min_unit_price_xaf: number
          region: string
          standard_unit: string
          updated_at?: string
        }
        Update: {
          commodity_key?: string
          display_name_en?: string
          display_name_fr?: string
          id?: string
          max_unit_price_xaf?: number
          min_unit_price_xaf?: number
          region?: string
          standard_unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      delivery_proofs: {
        Row: {
          ai_reasoning_en: string | null
          ai_reasoning_fr: string | null
          api_key_id: string | null
          audit_report: Json | null
          audit_status: string
          certificate_hash: string | null
          counter_signed_at: string | null
          counter_signed_by: string | null
          created_at: string
          duplicate_max_similarity: number | null
          exif_stripped: boolean
          external_metadata: Json
          extracted_receipt: Json | null
          id: string
          is_demo: boolean
          need_request_id: string
          organization_id: string
          policy_pack: string
          price_variance_flags: Json
          raw_receipt_s3_key: string
          raw_supply_s3_key: string
          receipt_embedding: string | null
          receipt_sha256: string
          reviewed_by: string | null
          reviewed_notes: string | null
          safeguarding_status: string
          sanitized_receipt_s3_key: string | null
          sanitized_supply_s3_key: string | null
          submitted_by: string
          supply_embedding: string | null
          supply_sha256: string
          verified_at: string | null
          visual_match_score: number | null
        }
        Insert: {
          ai_reasoning_en?: string | null
          ai_reasoning_fr?: string | null
          api_key_id?: string | null
          audit_report?: Json | null
          audit_status?: string
          certificate_hash?: string | null
          counter_signed_at?: string | null
          counter_signed_by?: string | null
          created_at?: string
          duplicate_max_similarity?: number | null
          exif_stripped?: boolean
          external_metadata?: Json
          extracted_receipt?: Json | null
          id?: string
          is_demo?: boolean
          need_request_id: string
          organization_id: string
          policy_pack?: string
          price_variance_flags?: Json
          raw_receipt_s3_key: string
          raw_supply_s3_key: string
          receipt_embedding?: string | null
          receipt_sha256: string
          reviewed_by?: string | null
          reviewed_notes?: string | null
          safeguarding_status?: string
          sanitized_receipt_s3_key?: string | null
          sanitized_supply_s3_key?: string | null
          submitted_by?: string
          supply_embedding?: string | null
          supply_sha256: string
          verified_at?: string | null
          visual_match_score?: number | null
        }
        Update: {
          ai_reasoning_en?: string | null
          ai_reasoning_fr?: string | null
          api_key_id?: string | null
          audit_report?: Json | null
          audit_status?: string
          certificate_hash?: string | null
          counter_signed_at?: string | null
          counter_signed_by?: string | null
          created_at?: string
          duplicate_max_similarity?: number | null
          exif_stripped?: boolean
          external_metadata?: Json
          extracted_receipt?: Json | null
          id?: string
          is_demo?: boolean
          need_request_id?: string
          organization_id?: string
          policy_pack?: string
          price_variance_flags?: Json
          raw_receipt_s3_key?: string
          raw_supply_s3_key?: string
          receipt_embedding?: string | null
          receipt_sha256?: string
          reviewed_by?: string | null
          reviewed_notes?: string | null
          safeguarding_status?: string
          sanitized_receipt_s3_key?: string | null
          sanitized_supply_s3_key?: string | null
          submitted_by?: string
          supply_embedding?: string | null
          supply_sha256?: string
          verified_at?: string | null
          visual_match_score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_proofs_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "workspace_api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_proofs_need_request_id_fkey"
            columns: ["need_request_id"]
            isOneToOne: false
            referencedRelation: "need_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_proofs_need_request_id_fkey"
            columns: ["need_request_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["need_request_id"]
          },
          {
            foreignKeyName: "delivery_proofs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_proofs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      funding_pledges: {
        Row: {
          amount_usd: number | null
          amount_xaf: number
          attestation_code: string
          created_at: string
          donor_org_name: string
          donor_type: string
          donor_user_id: string | null
          external_ref_id: string
          id: string
          is_public_donor: boolean
          need_request_id: string
          payment_rail: string
          payment_receipt_pii_redacted: boolean
          proof_due_at: string
          public_alias: string | null
          sanitized_payment_receipt_s3_key: string | null
          supplier_name_optional: string | null
          visibility_mode: string
        }
        Insert: {
          amount_usd?: number | null
          amount_xaf: number
          attestation_code?: string
          created_at?: string
          donor_org_name: string
          donor_type: string
          donor_user_id?: string | null
          external_ref_id: string
          id?: string
          is_public_donor?: boolean
          need_request_id: string
          payment_rail: string
          payment_receipt_pii_redacted?: boolean
          proof_due_at?: string
          public_alias?: string | null
          sanitized_payment_receipt_s3_key?: string | null
          supplier_name_optional?: string | null
          visibility_mode?: string
        }
        Update: {
          amount_usd?: number | null
          amount_xaf?: number
          attestation_code?: string
          created_at?: string
          donor_org_name?: string
          donor_type?: string
          donor_user_id?: string | null
          external_ref_id?: string
          id?: string
          is_public_donor?: boolean
          need_request_id?: string
          payment_rail?: string
          payment_receipt_pii_redacted?: boolean
          proof_due_at?: string
          public_alias?: string | null
          sanitized_payment_receipt_s3_key?: string | null
          supplier_name_optional?: string | null
          visibility_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "funding_pledges_need_request_id_fkey"
            columns: ["need_request_id"]
            isOneToOne: false
            referencedRelation: "need_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funding_pledges_need_request_id_fkey"
            columns: ["need_request_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["need_request_id"]
          },
        ]
      }
      ledger_anchors: {
        Row: {
          anchor_provider: string
          anchored_at: string
          external_entry_uuid: string | null
          external_log_index: number | null
          external_verify_url: string | null
          from_seq: number
          head_hash: string
          id: string
          inclusion_proof: Json | null
          to_seq: number
        }
        Insert: {
          anchor_provider?: string
          anchored_at?: string
          external_entry_uuid?: string | null
          external_log_index?: number | null
          external_verify_url?: string | null
          from_seq: number
          head_hash: string
          id?: string
          inclusion_proof?: Json | null
          to_seq: number
        }
        Update: {
          anchor_provider?: string
          anchored_at?: string
          external_entry_uuid?: string | null
          external_log_index?: number | null
          external_verify_url?: string | null
          from_seq?: number
          head_hash?: string
          id?: string
          inclusion_proof?: Json | null
          to_seq?: number
        }
        Relationships: []
      }
      ledger_events: {
        Row: {
          canonical_payload: string
          certificate_hash: string | null
          entity_id: string
          entity_type: string
          entry_hash: string
          event_timestamp: string
          event_type: string
          id: string
          payload: Json
          prev_hash: string
          seq: number
          signature_b64: string
          signing_key_id: string
        }
        Insert: {
          canonical_payload: string
          certificate_hash?: string | null
          entity_id: string
          entity_type: string
          entry_hash: string
          event_timestamp?: string
          event_type: string
          id?: string
          payload: Json
          prev_hash: string
          seq?: never
          signature_b64: string
          signing_key_id: string
        }
        Update: {
          canonical_payload?: string
          certificate_hash?: string | null
          entity_id?: string
          entity_type?: string
          entry_hash?: string
          event_timestamp?: string
          event_type?: string
          id?: string
          payload?: Json
          prev_hash?: string
          seq?: never
          signature_b64?: string
          signing_key_id?: string
        }
        Relationships: []
      }
      need_requests: {
        Row: {
          category: string
          created_at: string
          estimated_impact_label: string | null
          estimated_meals: number | null
          evidence_photo_s3_key: string | null
          expected_items: Json
          id: string
          notes: string | null
          organization_id: string
          status: string
          target_amount_usd: number
          target_amount_xaf: number
          title_en: string
          title_fr: string
        }
        Insert: {
          category?: string
          created_at?: string
          estimated_impact_label?: string | null
          estimated_meals?: number | null
          evidence_photo_s3_key?: string | null
          expected_items?: Json
          id?: string
          notes?: string | null
          organization_id: string
          status?: string
          target_amount_usd: number
          target_amount_xaf: number
          title_en: string
          title_fr: string
        }
        Update: {
          category?: string
          created_at?: string
          estimated_impact_label?: string | null
          estimated_meals?: number | null
          evidence_photo_s3_key?: string | null
          expected_items?: Json
          id?: string
          notes?: string | null
          organization_id?: string
          status?: string
          target_amount_usd?: number
          target_amount_xaf?: number
          title_en?: string
          title_fr?: string
        }
        Relationships: [
          {
            foreignKeyName: "need_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "need_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_payout_rails: {
        Row: {
          bank_account_holder: string | null
          bank_account_number: string | null
          bank_name: string | null
          bank_swift_code: string | null
          momo_account_name: string | null
          momo_number: string | null
          momo_provider: string | null
          organization_id: string
          payment_instructions: string | null
          preferred_payout_route: string
          preferred_supplier_name: string | null
          preferred_supplier_phone: string | null
          updated_at: string
        }
        Insert: {
          bank_account_holder?: string | null
          bank_account_number?: string | null
          bank_name?: string | null
          bank_swift_code?: string | null
          momo_account_name?: string | null
          momo_number?: string | null
          momo_provider?: string | null
          organization_id: string
          payment_instructions?: string | null
          preferred_payout_route?: string
          preferred_supplier_name?: string | null
          preferred_supplier_phone?: string | null
          updated_at?: string
        }
        Update: {
          bank_account_holder?: string | null
          bank_account_number?: string | null
          bank_name?: string | null
          bank_swift_code?: string | null
          momo_account_name?: string | null
          momo_number?: string | null
          momo_provider?: string | null
          organization_id?: string
          payment_instructions?: string | null
          preferred_payout_route?: string
          preferred_supplier_name?: string | null
          preferred_supplier_phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_payout_rails_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_payout_rails_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_private_contacts: {
        Row: {
          director_email_private: string | null
          director_name_private: string
          director_phone_private: string
          legal_doc_s3_key: string | null
          legal_doc_type: string | null
          legal_registration_number: string | null
          organization_id: string
          street_address_private: string | null
          updated_at: string
        }
        Insert: {
          director_email_private?: string | null
          director_name_private: string
          director_phone_private: string
          legal_doc_s3_key?: string | null
          legal_doc_type?: string | null
          legal_registration_number?: string | null
          organization_id: string
          street_address_private?: string | null
          updated_at?: string
        }
        Update: {
          director_email_private?: string | null
          director_name_private?: string
          director_phone_private?: string
          legal_doc_s3_key?: string | null
          legal_doc_type?: string | null
          legal_registration_number?: string | null
          organization_id?: string
          street_address_private?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_private_contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_private_contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organizations: {
        Row: {
          beneficiary_count: number | null
          created_at: string
          geo_precision: string
          id: string
          ladder_tier: string
          lat_public: number | null
          lng_public: number | null
          name: string
          org_type: string
          policy_pack: string
          region_public: string
          responsiveness_note: string | null
          responsiveness_rated_at: string | null
          responsiveness_rating: number | null
          slug: string
          trust_tier: string
          vetting_status: string
          vouched_by_org_id: string | null
        }
        Insert: {
          beneficiary_count?: number | null
          created_at?: string
          geo_precision?: string
          id?: string
          ladder_tier?: string
          lat_public?: number | null
          lng_public?: number | null
          name: string
          org_type: string
          policy_pack?: string
          region_public: string
          responsiveness_note?: string | null
          responsiveness_rated_at?: string | null
          responsiveness_rating?: number | null
          slug: string
          trust_tier?: string
          vetting_status?: string
          vouched_by_org_id?: string | null
        }
        Update: {
          beneficiary_count?: number | null
          created_at?: string
          geo_precision?: string
          id?: string
          ladder_tier?: string
          lat_public?: number | null
          lng_public?: number | null
          name?: string
          org_type?: string
          policy_pack?: string
          region_public?: string
          responsiveness_note?: string | null
          responsiveness_rated_at?: string | null
          responsiveness_rating?: number | null
          slug?: string
          trust_tier?: string
          vetting_status?: string
          vouched_by_org_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_vouched_by_org_id_fkey"
            columns: ["vouched_by_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_vouched_by_org_id_fkey"
            columns: ["vouched_by_org_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      peer_vouches: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          verified_by_admin: boolean
          vouch_note: string
          voucher_name: string
          voucher_role: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          verified_by_admin?: boolean
          vouch_note: string
          voucher_name: string
          voucher_role: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          verified_by_admin?: boolean
          vouch_note?: string
          voucher_name?: string
          voucher_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "peer_vouches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peer_vouches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          organization_id: string | null
          preferred_lang: string
          role: string
        }
        Insert: {
          created_at?: string
          full_name: string
          id?: string
          organization_id?: string | null
          preferred_lang?: string
          role?: string
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          organization_id?: string | null
          preferred_lang?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      trust_audit_logs: {
        Row: {
          actor_user_id: string | null
          created_at: string
          event_type: string
          id: string
          new_tier: string | null
          organization_id: string
          previous_tier: string | null
          reason: string
          related_org_id: string | null
          related_proof_id: string | null
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          new_tier?: string | null
          organization_id: string
          previous_tier?: string | null
          reason: string
          related_org_id?: string | null
          related_proof_id?: string | null
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          new_tier?: string | null
          organization_id?: string
          previous_tier?: string | null
          reason?: string
          related_org_id?: string | null
          related_proof_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trust_audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trust_audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "trust_audit_logs_related_org_id_fkey"
            columns: ["related_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trust_audit_logs_related_org_id_fkey"
            columns: ["related_org_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "trust_audit_logs_related_proof_id_fkey"
            columns: ["related_proof_id"]
            isOneToOne: false
            referencedRelation: "delivery_proofs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trust_audit_logs_related_proof_id_fkey"
            columns: ["related_proof_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["proof_id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          api_key_id: string | null
          created_at: string
          delivered: boolean
          event_type: string
          id: string
          organization_id: string
          proof_id: string | null
          response_snippet: string | null
          status_code: number | null
          target_url: string
        }
        Insert: {
          api_key_id?: string | null
          created_at?: string
          delivered?: boolean
          event_type: string
          id?: string
          organization_id: string
          proof_id?: string | null
          response_snippet?: string | null
          status_code?: number | null
          target_url: string
        }
        Update: {
          api_key_id?: string | null
          created_at?: string
          delivered?: boolean
          event_type?: string
          id?: string
          organization_id?: string
          proof_id?: string | null
          response_snippet?: string | null
          status_code?: number | null
          target_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "workspace_api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "webhook_deliveries_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "delivery_proofs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["proof_id"]
          },
        ]
      }
      workspace_api_keys: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          label: string
          last_used_at: string | null
          organization_id: string
          webhook_secret: string | null
          webhook_url: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          label?: string
          last_used_at?: string | null
          organization_id: string
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          label?: string
          last_used_at?: string | null
          organization_id?: string
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workspace_api_keys_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_api_keys_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
    }
    Views: {
      public_verified_ledger: {
        Row: {
          ai_reasoning_en: string | null
          ai_reasoning_fr: string | null
          audit_report: Json | null
          audit_status: string | null
          beneficiary_count: number | null
          category: string | null
          certificate_hash: string | null
          check_exif_stripped: boolean | null
          check_price_normal: boolean | null
          check_receipt_matched: boolean | null
          check_safeguarding_passed: boolean | null
          check_unique_image: boolean | null
          counter_signed_at: string | null
          created_at: string | null
          duplicate_max_similarity: number | null
          estimated_meals: number | null
          exif_stripped: boolean | null
          extracted_receipt: Json | null
          geo_precision: string | null
          is_demo: boolean | null
          ladder_tier: string | null
          lat_public: number | null
          lng_public: number | null
          need_request_id: string | null
          need_title_en: string | null
          need_title_fr: string | null
          org_type: string | null
          organization_id: string | null
          organization_name: string | null
          organization_slug: string | null
          organization_trust_tier: string | null
          policy_pack: string | null
          price_variance_flags: Json | null
          proof_id: string | null
          proof_policy_pack: string | null
          receipt_sha256: string | null
          region_public: string | null
          safeguarding_status: string | null
          sanitized_receipt_s3_key: string | null
          sanitized_supply_s3_key: string | null
          supply_sha256: string | null
          target_amount_usd: number | null
          target_amount_xaf: number | null
          verified_at: string | null
          visual_match_score: number | null
          vouched_by_org_id: string | null
          vouched_by_org_name: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_vouched_by_org_id_fkey"
            columns: ["vouched_by_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_vouched_by_org_id_fkey"
            columns: ["vouched_by_org_id"]
            isOneToOne: false
            referencedRelation: "public_verified_ledger"
            referencedColumns: ["organization_id"]
          },
        ]
      }
    }
    Functions: {
      find_similar_proofs: {
        Args: {
          exclude_id?: string
          query_embedding: string
          target_kind?: string
          threshold?: number
        }
        Returns: {
          certificate_hash: string
          created_at: string
          is_demo: boolean
          organization_id: string
          proof_id: string
          similarity: number
        }[]
      }
      get_ledger_head_locked: {
        Args: never
        Returns: {
          head_hash: string
          head_seq: number
        }[]
      }
      insert_ledger_event_locked: {
        Args: {
          p_canonical_payload: string
          p_certificate_hash: string
          p_entity_id: string
          p_entity_type: string
          p_entry_hash: string
          p_event_timestamp: string
          p_event_type: string
          p_expected_prev_hash: string
          p_payload: Json
          p_signature_b64: string
          p_signing_key_id: string
        }
        Returns: {
          entry_hash: string
          event_timestamp: string
          id: string
          prev_hash: string
          seq: number
          signature_b64: string
          signing_key_id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalAmplify">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
