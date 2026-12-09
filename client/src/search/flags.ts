/**
 * MAKE_SKIP_POSTGRES_SEARCH=true: the chef's agent search (find_agents, get_agent_details name lookup, the boot
 * warm-up of the search pool) never touches Postgres. Everything is answered straight from Convex.
 *
 * Scope: agent search only. The LangGraph checkpoints, the search bar route and `chef:migrate` are not affected.
 * Kept in its own file with no imports so it can be read from anywhere without pulling in `pg`.
 */
export const skipPostgresSearch = (): boolean => /^(1|true|yes|on)$/i.test((process.env.MAKE_SKIP_POSTGRES_SEARCH ?? "").trim());
