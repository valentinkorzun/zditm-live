<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale } from '#lib/paraglide/runtime.js';
</script>

<!-- One button per shipped locale. Paraglide's setLocale() stores the choice and loads the page
     again in that language, so the whole page is rendered in it at once. -->
<div role="group" aria-label={m.language_label()}>
	{#each locales as locale (locale)}
		<button type="button" aria-pressed={locale === getLocale()} onclick={() => setLocale(locale)}>
			{locale.toUpperCase()}
		</button>
	{/each}
</div>
