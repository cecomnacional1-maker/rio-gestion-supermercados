import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";

// CORS restringido: definir ALLOWED_ORIGINS (coma-separado) en los secrets de la función.
// Si no se define, se mantiene "*" por compatibilidad (ver informe de auditoría).
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",").map((o) => o.trim()).filter(Boolean);
let corsHeaders: Record<string, string> = {};
function buildCors(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED_ORIGINS.length === 0 ? "*" : (ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]);
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}
const VALID_ROLES = ["admin", "coordinator", "supervisor", "operator", "cecom"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optInt = (v: unknown) => v === null || v === undefined || (Number.isInteger(v) && (v as number) > 0);
function bad(msg: string, status = 400) {
  return new Response(JSON.stringify({ error: msg }), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type Role = "admin" | "coordinator" | "supervisor" | "operator" | "cecom";

Deno.serve(async (req) => {
  corsHeaders = buildCors(req);
  if (req.method !== "POST" && req.method !== "OPTIONS") return bad("Método no permitido", 405);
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

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return bad("JSON inválido");
    }
    if (!body || typeof body !== "object") return bad("Cuerpo inválido");
    const action = (body.action ?? "create") as string;
    if (!["create", "toggle_active"].includes(action)) return bad("Acción inválida");

    // 2. Bloquear / desactivar / reactivar cuenta
    if (action === "toggle_active") {
      const { target_user_id, active } = body as { target_user_id: string; active: boolean };
      if (typeof target_user_id !== "string" || !UUID_RE.test(target_user_id) || typeof active !== "boolean") {
        return bad("Parámetros inválidos");
      }
      if (target_user_id === actor.id) return bad("No puedes cambiar el estado de tu propia cuenta", 403);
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

    if (typeof username !== "string" || typeof full_name !== "string" || typeof password !== "string" ||
        !VALID_ROLES.includes(role as string) || !optInt(region_id) || !optInt(store_id)) {
      return bad("Datos de entrada inválidos");
    }
    if (username.length > 50 || full_name.trim().length < 1 || full_name.length > 120 || password.length > 128) {
      return bad("Longitud de campos inválida");
    }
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
      return new Response(JSON.stringify({ error: "No se pudo crear el usuario (¿nombre ya existe?)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: profErr } = await adminClient.from("profiles").insert({
      id: created.user.id,
      username: cleanUser,
      full_name: full_name.trim().replace(/[<>]/g, ""),
      role,
      region_id: finalRegionId,
      store_id: finalStoreId,
      active: true,
    });

    if (profErr) {
      await adminClient.auth.admin.deleteUser(created.user.id);
      console.error("profile insert error", profErr);
      return new Response(JSON.stringify({ error: "No se pudo crear el perfil" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, user_id: created.user.id, username: cleanUser }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("manage-users error", err);
    return new Response(JSON.stringify({ error: "Error interno" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
