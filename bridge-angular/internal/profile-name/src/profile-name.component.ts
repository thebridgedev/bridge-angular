import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { me, user } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The signed-in person's name, or their email while it has none. The element is bridge-svelte's
 * `<span data-bridge-profile-name>`, hidden while there is nothing to show. Put `class` and `style` on the element.
 */
@Component({
	selector: 'bridge-profile-name',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { 'data-bridge-profile-name': '', '[attr.hidden]': 'name() ? null : ""' },
	template: `{{ name() }}`,
})
export class ProfileName {
	protected readonly name = computed(() => {
		const profile = me().value;
		const full = [profile?.firstName, profile?.lastName].filter((part) => part && part.trim() !== '').join(' ');
		return full !== '' ? full : (profile?.email ?? user()?.email ?? '');
	});
}
