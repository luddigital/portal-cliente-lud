import { CascaAdminSeAdmin } from '@/app/admin/_components/CascaAdminSeAdmin';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <CascaAdminSeAdmin>{children}</CascaAdminSeAdmin>;
}
