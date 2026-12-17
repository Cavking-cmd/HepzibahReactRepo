import { useState } from "react";
import { DashboardLayout, type NavSection } from "@/components/layout/DashboardLayout";
import { OfficerHome } from "@/components/sections/fellowship/OfficerHome";
import { ReimbursementSection } from "@/components/sections/ReimbursementSection";
import { ClipboardList, Receipt } from "lucide-react";

const SECTIONS: NavSection[] = [
  { id: "my-centre", label: "My Centre", icon: ClipboardList },
  { id: "reimbursements", label: "My Reimbursements", icon: Receipt },
];

/** Fellowship Officer: their own centre and weekly attendance, nothing department-wide. */
export default function FellowshipOfficerDashboard() {
  const [activeSection, setActiveSection] = useState("my-centre");

  return (
    <DashboardLayout
      title="House Fellowship"
      roleLabel="Fellowship Officer"
      sections={SECTIONS}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
    >
      {activeSection === "my-centre" && <OfficerHome />}
      {activeSection === "reimbursements" && <ReimbursementSection mode="member" />}
    </DashboardLayout>
  );
}
