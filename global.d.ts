interface User {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: string;
  active: string;
}

interface File {
  id: number;
  name: string;
  format: string; // MIME type, e.g. "image/png" or "video/mp4"
  url: string; // private URL, requires Authorization header to fetch
}

interface Request {
  id: number;

  // Location details
  house: House | null;
  organization: OrganizationDetailed | string | null;
  entrance: number | null;
  floor: number | null;
  apartment: number | null;
  intercom_code: string | null;

  // People involved
  customer: string | null;
  customer_phone: string | null;
  applicant: string | null;
  applicant_phone: string | null;
  users: string[];

  // Timestamps (Format: "DD.MM.YYYY HH:MM")
  arrival_time: string; // e.g. "05.09.2025 11:58"
  complete_time: string; // same format
  created_at: string; // same format
  exist_time: string; // same format

  // Problem description
  problem:
    | string
    | {
        id: number;
        name: string;
      }
    | null;
  problem_customer: string | null;
  work_done: string | null;

  // Additional information
  note: string | null;
  paid: boolean;
  company_transport_id: number | null;

  // Request status and type
  status: string;
  priority: string;
  category: string | null;
  is_copy: boolean;

  files: File[];
}

interface HouseFile {
  id: number;
  name: string;
  format: string;
  mime_type: string;
  size: number;
  file: string; // full URL
}

interface House {
  id: number;
  city: string;
  street: string;
  number: string;
  full_address: string;

  // Optional address components
  region: string | null;
  area: string | null;
  complex: string | null;
  frame: string | null;
  building: string | null;

  // Building characteristics
  count_entrance: number | null;
  count_floor: number | null;
  count_apartment: number | null;
  square: string | null; // Stored as string in API (e.g., "799.30")

  // Access information
  intercom_code: string | null;
  key_location: string | null;

  // Maintenance schedule
  maintenance_from: string; // Format: "HH:MM"
  maintenance_to: string; // Format: "HH:MM"

  // Location coordinates
  lat: string; // Latitude as string
  long: string; // Longitude as string

  // References
  organization_id: number | null;
  address_type_id: number;

  // Property type
  commercial: boolean;

  // Metadata
  note: string | null;
  created_at: string; // ISO 8601 format
  updated_at: string; // ISO 8601 format
  deleted_at: string | null; // ISO 8601 format or null
  files: HouseFile[];
}

interface HouseDetailed extends House {
  exist_time: string; // "DD.MM.YYYY HH:mm"
  arrival_time: string; // "DD.MM.YYYY HH:mm"

  execpt_service_times: ExceptServiceTime[];

  house_tariff: HouseTariff;

  barrier: boolean;
  basement: boolean;
  technical_floor: boolean;
  vru: string | null;
  dhw: string | null;
  cws: string | null;
  heating_unit: string | null;
  pump: string | null;
}

interface Organization {
  id: number;
  name: string;
}

interface OrganizationDetailed extends Organization {
  full_name: string | null;
  address: string | null;
  phones: string[];
  schedule_id: number;
  time_from: string; // Format: "HH:MM"
  time_end: string; // Format: "HH:MM"
  start_cooperation: string; // Format: "YYYY-MM-DD"
  end_cooperation: string | null; // Format: "YYYY-MM-DD"
  branch_id: number;
  note: string | null;
}

interface OrganizationFormData {
  name: string;
  phones: string[];
  schedule_id: string;
  time_from: string;
  time_end: string;
  start_cooperation: string;
  branch_id: string;
  full_name: string | null;
  address: string | null;
  end_cooperation: string | null;
  note: string | null;
}

interface Branch {
  id: number;
  name: string;
}

interface Schedule {
  id: number;
  working: number;
  day_off: number;
  start_time: string; // Format: "HH:MM"
  end_time: string; // Format: "HH:MM"
}

interface AddressType {
  id: number;
  name: string;
}

interface ResourceOrganization {
  id: number;
  name: string;
}

interface Employee {
  id: number;
  organization_id: number;
  full_name: string;
  position: string;
  phone: string;
  note: string | null;
}

interface ExceptServiceTime {
  id?: number | null;
  day: number; // 1-7 (Monday-Sunday)
  time_from: string; // HH:MM
  time_to: string; // HH:MM
}

interface HouseTariffCreate {
  branch_id: string;
  organization_id: string;
  date_maintenance_from: string; // "DD.MM.YYYY HH:mm"
  date_maintenance_to: string; // "DD.MM.YYYY HH:mm"
  rate: boolean;
  sum_rate: string | null;
}

interface HouseTariffUpdate {
  date_maintenance_from: string; // YYYY-MM-DD
  date_maintenance_to: string; // YYYY-MM-DD
  rate: boolean;
  sum_rate: string | null;
}

interface HouseTariff extends HouseTariffCreate {
  id: number;
  house_id: number;
}

interface Call {
  id: number;
  created_at: string; // "DD.MM.YYYY HH:mm"
  record: string; // full URL to audio recording
  phone: string;
  duration: number; // seconds
  user_name: string;
  customer_name: string | null;
}
