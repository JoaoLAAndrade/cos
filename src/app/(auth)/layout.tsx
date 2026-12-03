import { UiMessages } from "@/components/ui-messages";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <UiMessages>{children}</UiMessages>;
}
