export const ROLES = ['user', 'admin'] as const;

export type Role = (typeof ROLES)[number];

/** What `authenticate` puts on the request: the id and role from the verified token. */
export interface AuthUser {
  id: string;
  role: Role;
}
