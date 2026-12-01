"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { inicioDoPapel, isPapelCrm, unidadeDoHost } from "@/lib/crm/unidades";
import { lerPermissoes } from "@/lib/crm/permissoes";

export async function login(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");

  if (!email || !password) {
    redirect("/crm/login?erro=1");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    redirect("/crm/login?erro=1");
  }

  // Vai direto para o início certo do papel e do domínio (crm./empregos.)
  // — evita redirect para outro domínio no meio da navegação.
  // Consultor: passa os CRMs liberados (igual ao proxy.ts). Sem isso todo
  // consultor caía em /crm/sem-acesso logo após o login (Kahori, 01/dez/2026).
  const { data: perfil } = await createAdminClient().from("perfis").select("*").eq("id", data.user.id).maybeSingle();
  const papel = isPapelCrm(perfil?.papel) ? perfil!.papel : null;
  const crms = papel === "consultor" ? lerPermissoes(perfil?.permissoes).crms : [];
  redirect(inicioDoPapel(papel, unidadeDoHost((await headers()).get("host")), crms));
}
