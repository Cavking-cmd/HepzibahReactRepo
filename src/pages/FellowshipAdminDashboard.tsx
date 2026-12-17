import { useState } from "react";
import { DashboardLayout, type NavSection } from "@/components/layout/DashboardLayout";
import { FellowshipDashboard } from "@/components/sections/fellowship/FellowshipDashboard";
import { CentreAssignmentsSection } from "@/components/sections/fellowship/CentreAssignmentsSection";
import { FellowshipAttendanceSection } from "@/components/sections/FellowshipAttendanceSection";
import { FellowshipCentersSection } from "@/components/sections/FellowshipCentersSection";
import { ReimbursementSection } from "@/components/sections/ReimbursementSection";
import { BarChart3, ClipboardList, Home, Link2, Receipt } from "lucide-react";

const SECTIONS: NavSection[] = [
  { id: "dashboard", label: "Fellowship Dashboard", icon: BarChart3 },
  { id: "assignments", label: "Centre Assignments", icon: Link2 },
  { id: "attendance", label: "Attendance Records", icon: ClipboardList },
  { id: "centres", label: "Fellowship Centres", icon: Home },
  { id: "reimbursements", label: "My Reimbursements", icon: Receipt },
];

/** Fellowship Admin: oversees every House Fellowship centre, its officer and its attendance. */
export default function FellowshipAdminDashboard() {
  const [activeSection, setActiveSection] = useState("dashboard");

  return (
    <DashboardLayout
      title="House Fellowship"
      roleLabel="Fellowship Admin"
      sections={SECTIONS}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
    >
      {activeSection === "dashboard" && <FellowshipDashboard />}
      {activeSection === "assignments" && <CentreAssignmentsSection />}
      {activeSection === "attendance" && <FellowshipAttendanceSection canWrite canApprove />}
      {activeSection === "centres" && <FellowshipCentersSection canWrite />}
      {activeSection === "reimbursements" && <ReimbursementSection mode="member" />}
    </DashboardLayout>
  );
}
