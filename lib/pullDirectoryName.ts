// The glue name comes from the server and any workspace member can change it,
// so it must not be able to move the directory outside the current one.
export function getPullDirectoryName(glueName: string, deploymentId: string): string {
  // deno-lint-ignore no-control-regex
  return `${glueName}-${deploymentId}`.replace(/[/\\:*?"<>|\x00-\x1f\x7f-\x9f]/g, "_");
}
