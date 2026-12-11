<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale } from '#lib/paraglide/runtime.js';

	// The page is prerendered, so the buttons are on it before the app starts, when no click can
	// switch the language. Each stays disabled until the app has started, so a click is never lost
	// without the button saying that it cannot be pressed yet.
	let canSwitch = $state(false);
	onMount(() => {
		canSwitch = true;
	});
</script>

<!-- setLocale() stores the choice and loads the page again in the chosen language. -->
<div role="group" aria-label={m.language_label()}>
	{#each locales as locale (locale)}
		<!-- A button reads in its own language, so anyone can find theirs. -->
		<button
			type="button"
			disabled={!canSwitch}
			aria-pressed={locale === getLocale()}
			onclick={() => setLocale(locale)}
		>
			{m.language_code({}, { locale })}
		</button>
	{/each}
</div>
