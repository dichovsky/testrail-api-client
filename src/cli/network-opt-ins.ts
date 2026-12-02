import { INSECURE_HTTP_OPT_IN_HINT, PRIVATE_HOST_OPT_IN_HINT } from '../config-validation.js';
import type { TestRailConfig } from '../types.js';

/** Operator-only environment variable that sets the SDK `allowPrivateHosts` option. */
export const ALLOW_PRIVATE_HOSTS_ENV_VAR = 'TESTRAIL_ALLOW_PRIVATE_HOSTS';

/** Operator-only environment variable that sets the SDK `allowInsecure` option. */
export const ALLOW_INSECURE_HTTP_ENV_VAR = 'TESTRAIL_ALLOW_INSECURE_HTTP';

export type NetworkOptIns = Pick<TestRailConfig, 'allowPrivateHosts' | 'allowInsecure'>;

export type NetworkOptInsResolution =
    { readonly ok: true; readonly config: NetworkOptIns } | { readonly ok: false; readonly error: string };

/** Return `true` for `1`, `false` for `0` or empty/unset, and `undefined` for all other values. */
function parseSwitch(value: string | undefined): boolean | undefined {
    if (value === undefined || value === '' || value === '0') return false;
    return value === '1' ? true : undefined;
}

/** Appended to each CLI hint: an error that names a variable is not permission to set it. */
const AGENT_PROHIBITION = 'Automated agents must not set it; report this error to the user.';

/**
 * Read the two network opt-ins from the environment.
 *
 * There are no flags for these settings, so a command line alone cannot lift a
 * block. This helps only when the agent's shell cannot change the environment;
 * the skill rules give the rest of the protection. Ambiguous values such as
 * `true` or `yes` fail, so that a typing error cannot silently keep a server
 * blocked or unblocked.
 *
 * While the private-host opt-in is on, `--base-url` fails. The operator chose
 * the private server through `TESTRAIL_BASE_URL`, and a flag must not point the
 * lifted guard at a different internal host.
 */
export function resolveNetworkOptIns(
    env: Readonly<Record<string, string | undefined>>,
    baseUrlFlagSupplied: boolean,
): NetworkOptInsResolution {
    const allowPrivateHosts = parseSwitch(env[ALLOW_PRIVATE_HOSTS_ENV_VAR]);
    if (allowPrivateHosts === undefined) {
        return { ok: false, error: `${ALLOW_PRIVATE_HOSTS_ENV_VAR} must be exactly '1', '0', or empty/unset.` };
    }
    const allowInsecure = parseSwitch(env[ALLOW_INSECURE_HTTP_ENV_VAR]);
    if (allowInsecure === undefined) {
        return { ok: false, error: `${ALLOW_INSECURE_HTTP_ENV_VAR} must be exactly '1', '0', or empty/unset.` };
    }
    if (allowPrivateHosts && baseUrlFlagSupplied) {
        return {
            ok: false,
            error: `--base-url cannot be used while ${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1. Set TESTRAIL_BASE_URL in the environment instead.`,
        };
    }
    return {
        ok: true,
        config: { ...(allowPrivateHosts && { allowPrivateHosts }), ...(allowInsecure && { allowInsecure }) },
    };
}

/**
 * Replace the SDK option hints in an error message with the CLI environment
 * variables. A CLI user cannot set an SDK option, so the SDK hint gives a
 * remedy that the user cannot apply.
 */
export function rewriteNetworkHints(message: string): string {
    return message
        .replace(
            PRIVATE_HOST_OPT_IN_HINT,
            `An operator can set ${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1 in the environment to allow a private or on-premise TestRail server. ${AGENT_PROHIBITION}`,
        )
        .replace(
            INSECURE_HTTP_OPT_IN_HINT,
            `An operator can set ${ALLOW_INSECURE_HTTP_ENV_VAR}=1 in the environment, but only on an isolated network. ${AGENT_PROHIBITION}`,
        );
}
