import { describe, expect, it } from 'vitest';
import { libFile } from '../../../test/files';
import { componentSource } from '../../../test/source';

const picker = componentSource('phone-input');

describe('the phone number field\'s picker', () => {
	it('shows flags as images, so they show on every system, and loads them only when used', () => {
		expect(picker).toMatch(/<img class="bridge-phone-flag"/);
		expect(picker).toMatch(/import\('country-flag-icons\/string\/3x2'\)/);
		// No flag emoji (regional indicator letters) anywhere in the component.
		expect(picker).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u);
	});

	it('never asks for or looks up a location', () => {
		expect(picker).not.toMatch(/geolocation|fetch\(|XMLHttpRequest|ipapi|ip-api/i);
		expect(libFile('internal/phone-input/src/phone.ts')).not.toMatch(/geolocation|fetch\(|XMLHttpRequest/i);
	});

	it('Enter in the search box chooses a country and never submits the form around the field', () => {
		expect(picker).toMatch(/onSearchKey\(event: KeyboardEvent\)[\s\S]*?event\.key === 'Enter'[\s\S]*?event\.preventDefault\(\)[\s\S]*?this\.choose\(/);
		// Every button in the picker is a plain button, so it never becomes the form's submit button.
		for (const button of picker.match(/<button\b[^>]*>/g) ?? []) expect(button).toMatch(/type="button"/);
	});

	it('searches by name, English name and code, and a number that cannot exist is flagged', () => {
		expect(picker).toMatch(/filterCountries\(this\.rows, this\.query\(\)\)/);
		expect(picker).toMatch(/readPhone\(this\.text\(\), this\.country\(\)\)/);
		expect(picker).toMatch(/this\.invalid\.set\(!reading\.empty && !reading\.possible\)/);
	});
});
