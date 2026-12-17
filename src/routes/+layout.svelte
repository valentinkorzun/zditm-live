<script lang="ts">
	import { onMount } from 'svelte';
	import { pwaInfo } from 'virtual:pwa-info';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import LanguageSwitcher from '#lib/LanguageSwitcher.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(() => {
		// The prerendered page declares English; a browser that prefers another shipped
		// locale switches on the client, and the document language follows.
		document.documentElement.lang = getLocale();
	});

	onMount(async () => {
		// pwaInfo is undefined in dev, where the service worker is disabled.
		if (!pwaInfo) return;
		const { registerSW } = await import('virtual:pwa-register');
		registerSW({ immediate: true });
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	{#if pwaInfo}
		<link rel="manifest" href={pwaInfo.webManifest.href} />
	{/if}
</svelte:head>

<header class="app-header">
	<LanguageSwitcher />
</header>

<main class="app-main">
	{@render children()}
</main>

<footer class="app-footer">
	{m.data_source_label()}
	<a href="https://www.zditm.szczecin.pl/en/zditm/for-developers">ZDiTM Szczecin</a>
</footer>
