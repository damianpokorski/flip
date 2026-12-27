<script lang="ts">
import type { Injection, TileHue } from "@flip/store";
import { onMount } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { SiteData } from "$lib/api";
import { createApi } from "$lib/api";
import { appState } from "$lib/app-state.svelte";
import ServiceForm from "../../../../components/settings/ServiceForm.svelte";

const api = createApi();
// biome-ignore lint/style/noNonNullAssertion: this route only matches when :id is present
const id = page.params.id!;

let loaded = $state(false);
let url = $state("");
let name = $state("");
let mark = $state("");
let hue = $state<TileHue | null>(null);
let host = $state("");
let healthCheckUrl = $state<string | null>(null);
let source = $state<"external" | "local">("external");
let localSlug = $state<string | null>(null);
let ws = $state("");
let pin = $state<string | null>(null);
let codes = $state("200");
let every = $state("30s");
let target = $state<"frame" | "external">("frame");
let proxyHeaders = $state(false);
let inject = $state<Injection[]>([]);
let lazyLoad = $state(false);
let sites = $state<SiteData[]>([]);

onMount(async () => {
  const [, sitesResult] = await Promise.all([
    appState.refresh(),
    api.api.sites.get(),
  ]);
  if (sitesResult.error) {
    console.error("Failed to load local sites", sitesResult.error);
  } else {
    sites = sitesResult.data;
  }
  const service = appState.services.find((s) => s.id === id);
  if (!service) {
    goto("/settings/services");
    return;
  }
  url = service.url;
  name = service.name;
  mark = service.mark;
  // The API always resolves `hue` to a concrete colour — `hueAuto` is what tells us whether
  // that colour was picked or derived, so the form can seed the Auto toggle correctly.
  hue = service.hueAuto ? null : service.hue;
  host = service.host;
  healthCheckUrl = service.healthCheckUrl;
  source = service.source;
  localSlug = service.localSlug;
  ws = service.ws;
  pin = service.pin;
  codes = service.codes;
  every = service.every;
  target = service.target;
  proxyHeaders = service.proxyHeaders;
  // Copied so edits stay local to the form until save instead of mutating appState.
  inject = service.inject.map((row) => ({ ...row }));
  lazyLoad = service.lazyLoad;
  loaded = true;
});

async function save() {
  const { error } = await api.api.services({ id }).put({
    name,
    mark,
    hue,
    host,
    url,
    healthCheckUrl,
    source,
    localSlug,
    ws,
    pin,
    codes,
    every,
    target,
    proxyHeaders,
    // A row with no key yet is an unfinished edit, not something to persist (the API would
    // reject it anyway).
    inject: inject.filter((row) => row.key.trim() !== ""),
    lazyLoad,
  });
  if (error) {
    console.error("Failed to update service", error);
    return;
  }
  await appState.refresh();
  goto("/settings/services");
}
</script>

<div class="edit-page">
	{#if loaded}
		<ServiceForm
			label="Save changes"
			bind:url
			bind:name
			bind:mark
			bind:hue
			bind:host
			bind:healthCheckUrl
			bind:source
			bind:localSlug
			bind:ws
			bind:pin
			bind:codes
			bind:every
			bind:target
			bind:proxyHeaders
			bind:inject
			bind:lazyLoad
			proxyAvailable={!!appState.proxyDomain}
			{sites}
			workspaces={appState.workspaces}
			onsave={save}
			oncancel={() => goto("/settings/services")}
		/>
	{/if}
</div>

<style>
	.edit-page {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
</style>
