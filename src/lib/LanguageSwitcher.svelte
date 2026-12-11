<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale } from '#lib/paraglide/runtime.js';
</script>

<!-- setLocale() stores the choice and loads the page again in the chosen language. -->
<div role="group" aria-label={m.language_label()}>
	{#each locales as locale (locale)}
		<!-- A button reads in its own language, so anyone can find theirs. -->
		<button type="button" aria-pressed={locale === getLocale()} onclick={() => setLocale(locale)}>
			{m.language_code({}, { locale })}
		</button>
	{/each}
</div>
