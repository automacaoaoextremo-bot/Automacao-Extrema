import type { Metadata } from "next";
import { CaixaClaroLanding } from "@/components/caixa-claro/caixa-claro-landing";

export const metadata: Metadata = {
  title: "Caixa Claro | Automação Extrema",
  description: "Organize contas, receitas, despesas e próximos compromissos com clareza para decidir.",
};

export default function CaixaClaroPage() {
  return <CaixaClaroLanding />;
}
