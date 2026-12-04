// The scoped JARVIS API on the platform. The only way JARVIS reads or writes anything.
export class PlatformError extends Error {
  constructor(public status: number, message: string, public code = 'error') { super(message); }
}

export class PlatformApi {
  constructor(private baseUrl: string, private token: () => string | null) {}

  private async call<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const token = this.token();
    if (!token) throw new PlatformError(0, 'No service token yet: start the platform first (it creates app/.jarvis/service-token).', 'no_token');
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/jarvis/v1${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e: any) {
      throw new PlatformError(0, `Platform not reachable at ${this.baseUrl} (${e?.cause?.code ?? e?.name ?? 'network error'}).`, 'offline');
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new PlatformError(res.status, data?.error?.message ?? `HTTP ${res.status}`, data?.error?.code);
    return data as T;
  }

  heartbeat(info: Record<string, unknown>) { return this.call('POST', '/heartbeat', info); }
  events(limit = 50) { return this.call<{ cursor: string; events: JarvisEvent[] }>('GET', `/events?limit=${limit}`); }
  ack(eventId: string, result: string) { return this.call('POST', `/events/${encodeURIComponent(eventId)}/ack`, { result }); }
  context(caseId: string) { return this.call<CaseContext>('GET', `/cases/${encodeURIComponent(caseId)}/context`); }
  document(id: string) { return this.call<{ id: string; filename: string; sha256: string; contentBase64: string }>('GET', `/documents/${encodeURIComponent(id)}`); }
  inbound(body: unknown) { return this.call<{ emailId: string; status: string; caseId: string | null; reason: string | null; duplicate: boolean }>('POST', '/inbound', body); }
  email(id: string) { return this.call<any>('GET', `/inbound/${encodeURIComponent(id)}`); }
  task(body: unknown) { return this.call<{ taskId: string; duplicate: boolean; drafts: any[] }>('POST', '/tasks', body); }
  notification(id: string) { return this.call<any>('GET', `/notifications/${encodeURIComponent(id)}`); }
  attempt(id: string, body: unknown) { return this.call<any>('POST', `/notifications/${encodeURIComponent(id)}/attempts`, body); }
}

export interface JarvisEvent { id: string; seq: number; type: string; caseId: string | null; caseVersion: number | null; entityType: string; entityId: string; internal: boolean; }

export interface Revision { id: string; revision: number; price: string; currency: string; deliveryBasis: string; freight: string; validUntil: string; paymentTerms: string; specDocumentId: string | null; submittedBy: string; }
export interface CaseContext {
  case: { id: string; status: string; version: number; responsibleUserId: string | null; responsibleName: string | null; responsibleLabel: string; nextAction: string;
    product: string; quantity: string; destination: string; windowFrom: string; windowTo: string };
  rfq: { id: string; status: string; buyerUserId: string; buyerOrganizationId: string } | null;
  offers: { id: string; organizationId: string; organizationName: string; status: string; currentRevision: number; revisions: Revision[] }[];
  awardRevisionId: string | null;
  people: { userId: string; name: string; role: string; organizationId: string }[];
}
