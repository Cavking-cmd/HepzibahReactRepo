import { useState } from "react";
import { DashboardLayout, type NavSection } from "@/components/layout/DashboardLayout";
import { FellowshipCentersSection } from "@/components/sections/FellowshipCentersSection";
import { FellowshipAttendanceSection } from "@/components/sections/FellowshipAttendanceSection";
import { FellowshipReports } from "@/components/sections/reports/FellowshipReports";
import { BarChart3, ClipboardList, Home } from "lucide-react";

const SECTIONS: NavSection[] = [
  { id: "centers", label: "Fellowship Centers", icon: Home },
  { id: "fellowship-attendance", label: "Fellowship Attendance", icon: ClipboardList },
  { id: "reports", label: "Reports", icon: BarChart3 },
];

/** Fellowship Admin: the centres (and their officers), attendance and the fellowship reports. */
export default function FellowshipAdminDashboard() {
  const [activeSection, setActiveSection] = useState("centers");

  return (
    <DashboardLayout
      title="Fellowship Admin"
      roleLabel="Fellowship Admin"
      sections={SECTIONS}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
    >
      {activeSection === "centers" && <FellowshipCentersSection canWrite />}
      {activeSection === "fellowship-attendance" && <FellowshipAttendanceSection canWrite canApprove />}
      {activeSection === "reports" && (
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold">Reports</h2>
            <p className="text-sm text-muted-foreground">House Fellowship attendance and performance from live records.</p>
          </div>
          <FellowshipReports />
        </div>
      )}
    </DashboardLayout>
  );
}
