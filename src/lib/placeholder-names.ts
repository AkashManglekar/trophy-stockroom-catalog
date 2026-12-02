import { supabase } from "@/integrations/supabase/client";
import type { LinePlan } from "@/lib/receive-plan";

/**
 * Designs created without a design name are called "<Type> <design code>", using the code the
 * database actually assigned (the preview's guess can differ if someone else added one meanwhile).
 */
export async function nameUnnamedDesigns(
  created: { product_id: string; line_no?: number | undefined }[],
  lineIds: string[],
  plans: Record<string, LinePlan | undefined>,
) {
  const ids = created
    .filter((c) => {
      const id = c.line_no ? lineIds[c.line_no - 1] : undefined;
      return !!id && !!plans[id]?.preview?.placeholderName;
    })
    .map((c) => c.product_id);
  if (!ids.length) return;
  const { data } = await supabase.from("products").select("family_id").in("id", ids);
  const fams = [...new Set((data ?? []).map((x) => x.family_id).filter((x): x is string => !!x))];
  for (const f of fams) {
    const { error } = await supabase.rpc("set_placeholder_name", { p_family: f });
    if (error) throw new Error(error.message);
  }
}
