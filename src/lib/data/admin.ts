import { supabase, ok } from '../supabase';

export interface Role { id: string; name: string; description: string | null; is_system_admin: boolean; is_active: boolean }
export interface Member { user_id: string; role_id: string; granted_at: string }
export interface Invite { id: string; email: string; full_name: string | null; role_id: string; status: string; created_at: string }
export interface Rule { id: string; name: string; priority: number; min_amount: number | null; max_amount: number | null; category_id: string | null; planned: boolean | null; emergency: boolean | null; over_budget: boolean | null; sequential: boolean; is_active: boolean }
export interface RuleStep { id: string; rule_id: string; step_no: number; permission_code: string; required_count: number }
export interface AuditRow { id: number; occurred_at: string; actor_user_id: string | null; action: string; table_name: string; record_id: string | null; reason: string | null; changed_fields: string[] | null }
export interface Notice { id: string; kind: string; title: string; body: string | null; created_at: string; read_at: string | null }

export interface ViewAsCandidate { userId: string; name: string; email: string | null; status: string; roles: string[]; perms: string[] }

export const admin = {
  /** Everyone in this organisation with the roles they hold and what those roles allow, for the admin's "View as" picker. */
  async viewAsCandidates(): Promise<ViewAsCandidate[]> {
    const [people, rows] = await Promise.all([
      supabase.from('profiles').select('id,full_name,email,status').order('full_name'),
      supabase.from('user_roles').select('user_id,roles(name,role_permissions(permission_code))').is('revoked_at', null),
    ]);
    const held = new Map<string, { roles: string[]; perms: Set<string> }>();
    (ok(rows) as unknown as { user_id: string; roles: { name: string; role_permissions: { permission_code: string }[] } | null }[]).forEach((r) => {
      if (!r.roles) return; const h = held.get(r.user_id) ?? { roles: [], perms: new Set<string>() };
      h.roles.push(r.roles.name); r.roles.role_permissions.forEach((p) => h.perms.add(p.permission_code)); held.set(r.user_id, h);
    });
    return (ok(people) as unknown as { id: string; full_name: string; email: string | null; status: string }[]).filter((p) => held.has(p.id)).map((p) => ({
      userId: p.id, name: p.full_name || p.email || 'Unnamed', email: p.email, status: p.status, roles: held.get(p.id)!.roles, perms: [...held.get(p.id)!.perms] }));
  },
  async logViewAs(type: 'view_as.start' | 'view_as.stop', targetUserId: string) { ok(await supabase.rpc('log_event', { p_type: type, p_detail: { target_user_id: targetUserId } })); },
  async roles() { return ok(await supabase.from('roles').select('id,name,description,is_system_admin,is_active').order('name')) as unknown as Role[]; },
  async permissions() { return ok(await supabase.from('permissions').select('code,description').order('code')) as unknown as { code: string; description: string }[]; },
  async rolePermissions() { return ok(await supabase.from('role_permissions').select('role_id,permission_code')) as unknown as { role_id: string; permission_code: string }[]; },
  async userRoles() { return ok(await supabase.from('user_roles').select('user_id,role_id,granted_at').is('revoked_at', null)) as unknown as Member[]; },
  async profiles() { return ok(await supabase.from('profiles').select('id,full_name,email,status').order('full_name')) as unknown as { id: string; full_name: string; email: string | null; status: string }[]; },
  async invites() { return ok(await supabase.from('user_invites').select('id,email,full_name,role_id,status,created_at').eq('status', 'pending').order('created_at', { ascending: false })) as unknown as Invite[]; },
  async inviteUser(email: string, fullName: string, roleId: string) { return ok(await supabase.rpc('invite_user', { p_email: email, p_full_name: fullName, p_role_id: roleId })) as string; },
  /** Creates the sign-in for a pending invite and returns a one-time temporary password (never stored or emailed). */
  async createLogin(email: string): Promise<{ email: string; password: string }> {
    const { data: d, error } = await supabase.functions.invoke('create-login', { body: { email } });
    if (error) {
      let msg = error.message;
      try { const j = await (error as unknown as { context: Response }).context.json(); if (j?.error) msg = j.error; } catch { /* keep the generic text */ }
      throw new Error(msg);
    }
    return d as { email: string; password: string };
  },
  async cancelInvite(id: string, reason: string) { ok(await supabase.rpc('cancel_invite', { p_invite_id: id, p_reason: reason })); },
  async grantRole(user: string, role: string) { return ok(await supabase.rpc('grant_role', { p_user_id: user, p_role_id: role })) as string; },
  async revokeRole(user: string, role: string, reason: string) { ok(await supabase.rpc('revoke_role', { p_user_id: user, p_role_id: role, p_reason: reason })); },
  async setUserStatus(user: string, status: 'active' | 'disabled', reason: string) { ok(await supabase.rpc('set_user_status', { p_user_id: user, p_status: status, p_reason: reason })); },
  async removeUser(user: string, reason: string) { ok(await supabase.rpc('remove_user', { p_user_id: user, p_reason: reason })); },

  async saveRole(row: { id?: string; name: string; description?: string | null; is_active?: boolean }) {
    const { id, ...rest } = row;
    ok(await (id ? supabase.from('roles').update(rest).eq('id', id) : supabase.from('roles').insert(rest)));
  },
  async grantPermission(roleId: string, code: string) { ok(await supabase.from('role_permissions').insert({ role_id: roleId, permission_code: code })); },
  async revokePermission(roleId: string, code: string) { ok(await supabase.from('role_permissions').delete().eq('role_id', roleId).eq('permission_code', code)); },

  async allSettings() { return ok(await supabase.from('settings').select('key,value,description').order('key')) as unknown as { key: string; value: unknown; description: string | null }[]; },
  async saveSetting(key: string, value: unknown) { ok(await supabase.from('settings').update({ value }).eq('key', key)); },

  async rules() { return ok(await supabase.from('approval_rules').select('*').order('priority')) as unknown as Rule[]; },
  async ruleSteps() { return ok(await supabase.from('approval_rule_steps').select('*').order('step_no')) as unknown as RuleStep[]; },
  async saveRule(row: Partial<Rule> & { name: string }) {
    const { id, ...rest } = row;
    return ok(await (id ? supabase.from('approval_rules').update(rest).eq('id', id) : supabase.from('approval_rules').insert(rest).select('id').single())) as unknown as { id: string } | null;
  },
  async saveRuleStep(row: { id?: string; rule_id: string; step_no: number; permission_code: string; required_count: number }) {
    const { id, ...rest } = row;
    ok(await (id ? supabase.from('approval_rule_steps').update(rest).eq('id', id) : supabase.from('approval_rule_steps').insert(rest)));
  },
  async auditLog(limit = 100, table?: string) {
    let q = supabase.from('audit_log').select('id,occurred_at,actor_user_id,action,table_name,record_id,reason,changed_fields').order('id', { ascending: false }).limit(limit);
    if (table) q = q.eq('table_name', table);
    return ok(await q) as unknown as AuditRow[];
  },
  async verifyChain() { return ok(await supabase.rpc('verify_audit_chain')); },
  async saveOrganisation(id: string, row: Record<string, unknown>) { ok(await supabase.from('organisations').update(row).eq('id', id)); },
  async organisation(id: string) { return ok(await supabase.from('organisations').select('*').eq('id', id).single()) as unknown as Record<string, string | null>; },
  async createOrganisation(name: string, slug: string, adminEmail: string) { return ok(await supabase.rpc('create_organisation', { p_name: name, p_slug: slug, p_admin_email: adminEmail })) as string; },
  async isPlatformAdmin(userId: string) { return !!ok(await supabase.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle()); },

  async notices() { return ok(await supabase.from('notifications').select('id,kind,title,body,created_at,read_at').is('dismissed_at', null).order('created_at', { ascending: false }).limit(30)) as unknown as Notice[]; },
  async markRead(ids?: string[]) { return ok(await supabase.rpc('mark_notifications_read', { p_ids: ids ?? null })) as number; },
};
