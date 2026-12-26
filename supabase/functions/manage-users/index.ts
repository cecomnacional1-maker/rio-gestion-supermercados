import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Role = "admin" | "coordinator" | "supervisor" | "operator" | "cecom";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Verificar quién llama la función
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "No autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: actor, error: actorErr } = await adminClient
      .from("profiles")
      .select("id, role, region_id, store_id, active")
      .eq("id", userData.user.id)
      .single();

    if (actorErr || !actor || !actor.active) {
      return new Response(JSON.stringify({ error: "Perfil inactivo o inválido" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const action = body.action as "create" | "toggle_active";

    // 2. Bloquear / desactivar / reactivar cuenta
    if (action === "toggle_active") {
      const { target_user_id, active } = body as { target_user_id: string; active: boolean };
      const { data: target } = await adminClient
        .from("profiles")
        .select("id, role, region_id, store_id")
        .eq("id", target_user_id)
        .single();

      if (!target) {
        return new Response(JSON.stringify({ error: "Usuario no encontrado" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const canManageTarget =
        actor.role === "admin" ||
        (actor.role === "coordinator" &&
          ["supervisor", "operator"].includes(target.role) &&
          target.region_id === actor.region_id) ||
        (actor.role === "supervisor" &&
          target.role === "operator" &&
          target.store_id === actor.store_id);

      if (!canManageTarget) {
        return new Response(JSON.stringify({ error: "Sin permiso sobre este usuario" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await adminClient.from("profiles").update({ active }).eq("id", target_user_id);
      await adminClient.auth.admin.updateUserById(target_user_id, {
        ban_duration: active ? "none" : "876000h",
      });

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Crear usuario nuevo
    const { username, full_name, password, role, region_id, store_id } = body as {
      username: string;
      full_name: string;
      password: string;
      role: Role;
      region_id?: number | null;
      store_id?: number | null;
    };

    const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    if (!cleanUser || !password || password.length < 8) {
      return new Response(JSON.stringify({ error: "Usuario o contraseña inválidos (mín. 8)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validar jerarquía y alcance
    let finalRegionId: number | null = region_id ?? null;
    let finalStoreId: number | null = store_id ?? null;

    if (actor.role === "admin") {
      if (role === "admin") {
        return new Response(JSON.stringify({ error: "No se permite crear otro admin aquí" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (role === "cecom") {
        finalRegionId = null;
        finalStoreId = null;
      }
    } else if (actor.role === "coordinator") {
      if (!["supervisor", "operator"].includes(role)) {
        return new Response(JSON.stringify({ error: "Coordinador solo crea supervisor u operador" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      finalRegionId = actor.region_id;
      if (role === "operator" && !finalStoreId) {
        return new Response(JSON.stringify({ error: "Debes indicar la tienda del operador" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else if (actor.role === "supervisor") {
      if (role !== "operator") {
        return new Response(JSON.stringify({ error: "Supervisor solo crea operadores" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      finalStoreId = actor.store_id;
      const { data: storeRow } = await adminClient
        .from("stores")
        .select("region_id")
        .eq("id", finalStoreId)
        .single();
      finalRegionId = storeRow?.region_id ?? null;
    } else {
      return new Response(JSON.stringify({ error: "Tu rol no puede crear usuarios" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const internalEmail = `${cleanUser}@rio.local`;
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
    });

    if (createErr || !created.user) {
      return new Response(JSON.stringify({ error: createErr?.message || "Error al crear auth user" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: profErr } = await adminClient.from("profiles").insert({
      id: created.user.id,
      username: cleanUser,
      full_name: full_name.trim(),
      role,
      region_id: finalRegionId,
      store_id: finalStoreId,
      active: true,
    });

    if (profErr) {
      await adminClient.auth.admin.deleteUser(created.user.id);
      return new Response(JSON.stringify({ error: profErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, user_id: created.user.id, username: cleanUser }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
