import { UserFacingError } from "../lib/UserFacingError.ts";
import { Input } from "@cliffy/prompt/input";
import { Select } from "@cliffy/prompt/select";
import { bold, dim } from "@std/fmt/colors";
import { checkForAuthCredsOtherwiseExit } from "../auth.ts";
import {
  type AccountDTO,
  getAccounts,
  getGlueById,
  type GlueDTO,
  migrateGlue,
  type MigrateGlueParams,
  type MigrateGlueSuccess,
  type SecretConflictResolution,
} from "../backend.ts";
import { isPrefixId } from "../common.ts";
import { prettyLabels } from "../lib/prettyLabels.ts";
import {
  describeWorkspace,
  findGlueByName,
  getMyWorkspaces,
  pickWorkspace,
  updateFileWorkspaceAfterMove,
  type WorkspaceOptions,
  type WorkspaceRef,
} from "../lib/workspaces.ts";
import { runStep } from "../ui/utils.ts";
import { confirmUnlessYes } from "../lib/confirm.ts";
import { askUserForGlue, displayNameForAccount } from "./common.ts";

export const SECRET_CONFLICT_OPTIONS = ["use-target", "overwrite"] as const;

interface MigrateOptions extends WorkspaceOptions {
  to?: string;
  newName?: string;
  onSecretConflict?: (typeof SECRET_CONFLICT_OPTIONS)[number];
  yes?: boolean;
}

const isInteractive = () => Deno.stdin.isTerminal() && Deno.stdout.isTerminal();

/**
 * glue migrate [glue] --to <workspace>
 *
 * Moves a deploy glue to another workspace, along with the accounts and
 * secrets it uses. `--workspace` narrows which workspace the glue is found in.
 */
export async function migrate(options: MigrateOptions, query?: string) {
  await checkForAuthCredsOtherwiseExit();

  const glue = await findGlueToMigrate(options, query);
  const to = await pickWorkspace({ workspace: options.to }, {
    purpose: `move ${glue.name} to`,
    candidates: (mine) => mine.filter((w) => w.id !== glue.workspaceId),
    noCandidatesMessage:
      "You're only in one workspace. Create another with `glue workspace create`.",
  });
  // Don't load the user's workspaces just to show the source's name: they're
  // already loaded only if `--to` wasn't passed.
  const from: WorkspaceRef =
    (options.to ? undefined : (await getMyWorkspaces()).find((w) => w.id === glue.workspaceId)) ??
      { id: glue.workspaceId };

  const params: MigrateGlueParams = {
    toWorkspaceId: to.id,
    newName: options.newName,
    onSecretConflict: toSecretConflictResolution(options.onSecretConflict),
  };

  // Do a dry run first, resolving the expected failures, then show the plan.
  const plan = await resolveMigrationPlan(glue, params);
  const accountsById = plan.leasedAccountIds.length > 0
    ? new Map((await runStep("Loading accounts...", () => getAccounts())).map((a) => [a.id, a]))
    : new Map<string, AccountDTO>();
  console.log(
    `\nMoving ${bold(glue.name)} from ${describeWorkspace(from)} to ${describeWorkspace(to)}${
      params.newName ? ` as ${bold(params.newName)}` : ""
    }.`,
  );
  printPlan(plan, accountsById);

  if (!await confirmUnlessYes("Move the glue?", options.yes)) {
    return;
  }

  const result = await runStep(
    `Moving ${glue.name}...`,
    () => migrateGlue(glue.id, { ...params, dryRun: false }),
  );
  if (!result.ok) {
    // Only possible if something changed since the dry run.
    throw new UserFacingError(result.message);
  }
  await updateFileWorkspaceAfterMove(glue, to.id, params.newName);
  if (params.newName) {
    console.log(
      dim(
        `If you deploy this glue from a script file, update its name there (e.g. a \`// glue-name ${params.newName}\` comment) so future deploys go to the renamed glue.`,
      ),
    );
  }
}

async function findGlueToMigrate(options: MigrateOptions, query?: string): Promise<GlueDTO> {
  let glue: GlueDTO | undefined;
  if (query && isPrefixId(query, "g")) {
    glue = await runStep("Loading glue...", () => getGlueById(query));
  } else if (query) {
    glue = await findGlueByName(query, "deploy", options);
  } else if (isInteractive()) {
    glue = await askUserForGlue(options);
  } else {
    throw new UserFacingError("You must provide a glue name when not running in a terminal");
  }
  if (!glue) {
    throw new UserFacingError(query ? `Glue ${query} not found` : "No glue found");
  }
  if (glue.environment === "dev") {
    throw new UserFacingError("Dev glues can't be migrated");
  }
  return glue;
}

function toSecretConflictResolution(
  option: MigrateOptions["onSecretConflict"],
): SecretConflictResolution {
  switch (option) {
    case "use-target":
      return "useTarget";
    case "overwrite":
      return "overwrite";
    case undefined:
      return "fail";
  }
}

/**
 * Dry-runs the migration until it would succeed, asking the user how to
 * resolve secret and name conflicts along the way. Mutates `params` with their
 * choices.
 */
async function resolveMigrationPlan(
  glue: GlueDTO,
  params: MigrateGlueParams,
): Promise<MigrateGlueSuccess> {
  while (true) {
    const result = await runStep(
      "Checking what needs to move...",
      () => migrateGlue(glue.id, { ...params, dryRun: true }),
    );
    if (result.ok) {
      return result.result;
    }

    switch (result.error) {
      case "secret_conflicts": {
        if (!isInteractive()) {
          throw new UserFacingError(
            `The target workspace already has different values for these secrets: ${
              result.names.join(", ")
            }. Pass --on-secret-conflict use-target or overwrite.`,
          );
        }
        console.log(
          `\nThe target workspace already has different values for these secrets: ${
            bold(result.names.join(", "))
          }`,
        );
        params.onSecretConflict = await Select.prompt({
          message: "Which values should the glue use?",
          options: [
            { name: "Keep the target workspace's values", value: "useTarget" },
            { name: "Overwrite them with this glue's values", value: "overwrite" },
          ],
        }) as SecretConflictResolution;
        break;
      }
      case "name_conflict": {
        if (!isInteractive()) {
          throw new UserFacingError(
            "The target workspace already has a glue with that name. Pass --new-name to rename it.",
          );
        }
        console.log("\nThe target workspace already has a glue with that name.");
        params.newName = await Input.prompt({ message: "New name for the glue" });
        break;
      }
      case "missing_account_leases": {
        const lines = result.accounts.map((a) =>
          ` - ${a.type} {${prettyLabels(a.labels)}} owned by ${a.ownerEmail ?? a.ownerUserId}: ` +
          `they can run \`glue accounts lease ${a.id} --workspace ${params.toWorkspaceId}\``
        );
        throw new UserFacingError(
          `The glue uses accounts that aren't available in the target workspace, and you don't own them:\n${
            lines.join("\n")
          }`,
        );
      }
    }
  }
}

function printPlan(plan: MigrateGlueSuccess, accountsById: ReadonlyMap<string, AccountDTO>) {
  if (plan.leasedAccountIds.length > 0) {
    console.log("Your accounts it uses will be leased to the target workspace:");
    for (const id of plan.leasedAccountIds) {
      const account = accountsById.get(id);
      console.log(
        account ? ` - ${displayNameForAccount(account)}` : ` - ${dim(id)}`,
      );
    }
  }
  const actionDescriptions = {
    copied: "copied",
    reused: "already there with the same value",
    usedTarget: "keeping the target workspace's value",
    overwritten: "overwriting the target workspace's value",
  } as const;
  for (const secret of plan.secrets) {
    console.log(`Secret ${bold(secret.name)}: ${actionDescriptions[secret.action]}`);
  }
}
