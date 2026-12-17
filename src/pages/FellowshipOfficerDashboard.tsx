import { DashboardLayout, type NavSection } from "@/components/layout/DashboardLayout";
import { OfficerHome } from "@/components/sections/fellowship/OfficerHome";
import { ClipboardList } from "lucide-react";

const SECTIONS: NavSection[] = [{ id: "attendance", label: "Record Attendance", icon: ClipboardList }];

/** Fellowship Officer: records attendance for the one centre linked to them. Nothing else. */
export default function FellowshipOfficerDashboard() {
  return (
    <DashboardLayout
      title="Fellowship Officer"
      roleLabel="Fellowship Officer"
      sections={SECTIONS}
      activeSection="attendance"
      onSectionChange={() => undefined}
    >
      <OfficerHome />
    </DashboardLayout>
  );
}
