import { describe, expect, it } from 'vitest';
import { parseFavourites } from './favourites';

describe('the stored favourite stops', () => {
	it('are none when nothing is stored', () => {
		expect(parseFavourites(null)).toEqual([]);
	});

	it('are the names of a stored list', () => {
		expect(parseFavourites('["Brama Portowa","Bałtycka"]')).toEqual(['Brama Portowa', 'Bałtycka']);
	});

	it('are none when what is stored is not complete JSON', () => {
		expect(parseFavourites('["Brama Portowa"')).toEqual([]);
		expect(parseFavourites('')).toEqual([]);
	});

	it('are none when what is stored is not a list', () => {
		expect(parseFavourites('{"name":"Brama Portowa"}')).toEqual([]);
		expect(parseFavourites('"Brama Portowa"')).toEqual([]);
		expect(parseFavourites('42')).toEqual([]);
		expect(parseFavourites('null')).toEqual([]);
	});

	it('keep only the names of a list that holds other things too', () => {
		expect(parseFavourites('["Brama Portowa",17,null,{"name":"Bałtycka"}]')).toEqual([
			'Brama Portowa'
		]);
	});
});
