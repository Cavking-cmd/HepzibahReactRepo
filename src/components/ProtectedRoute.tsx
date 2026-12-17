import { Navigate } from "react-router-dom";
import { useAuth } from "@/lib/auth";

interface ProtectedRouteProps {
  requiredRole?: string;
  anyRole?: boolean;
  /** Only people who hold the role itself (admins are not let in automatically). */
  exact?: boolean;
  children: React.ReactNode;
}

export function ProtectedRoute({ requiredRole, anyRole, exact, children }: ProtectedRouteProps) {
  const { isAuthenticated, hasRole } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const isSuperAdmin = !exact && (hasRole("Admin") || hasRole("AccountsAdmin"));

  if (!anyRole && requiredRole && !isSuperAdmin && !hasRole(requiredRole)) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
