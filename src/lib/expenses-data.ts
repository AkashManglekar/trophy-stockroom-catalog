import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Expense } from "@/lib/expenses";

export const useExpenses = (enabled = true) =>
  useQuery({
    queryKey: ["expenses"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expenses")
        .select("*")
        .order("expense_date", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as Expense[];
    },
  });
