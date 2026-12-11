/**
 * What the ZDiTM API v2 answers, written from `tests/fixtures/zditm/`. `client.ts` hands out the
 * `data` of an answer; a trajectory has no `data` and is handed out whole. Every time is UTC,
 * exactly as the API writes it, such as "2026-12-11T22:53:44.267551Z".
 */

/** One post of a stop, the pole a departure board belongs to: an item of `GET /stops`. */
export type StopPost = {
	id: number;
	/** The post's number, such as "10812"; `GET /departure-boards/{number}` takes it. */
	number: string;
	/** The name of the stop, which every post of that stop shares. */
	name: string;
	latitude: number;
	longitude: number;
	/** Whether the post is served on request. */
	request_stop: boolean;
	/** Whether the post has a park-and-ride car park. */
	park_and_ride: boolean;
	/** Whether the post is a technical one, such as "(tech.) Elektrownia". */
	technical: boolean;
	/** The railway station the post is at, such as "Szczecin Główny"; null at any other post. */
	railway_station_name: string | null;
	updated_at: string;
};

/** A stop's name with the number of one of its posts. */
export type StopRef = { name: string; number: string };

/** A line: an item of `GET /lines`. */
export type Line = {
	id: number;
	/** The number shown for the line, such as "7", "522" or "A". */
	number: string;
	/** "DAY" or "NIGHT" in the fixtures. */
	type: string;
	/** "NORMAL" or "FAST" in the fixtures. */
	subtype: string;
	/** "BUS" or "TRAM" in the fixtures. */
	vehicle_type: string;
	/** Whether the line runs on request only. */
	on_demand: boolean;
	/** Whether ZDiTM highlights the line. */
	highlighted: boolean;
	/** Where the line comes in ZDiTM's own order. */
	sort_order: number;
	updated_at: string;
};

/** A text by language code: `pl`, `en`, `de` and `uk` in the fixtures. */
export type LocalizedText = { pl: string; en: string; de: string; uk: string };

/** What the ticket machine on a vehicle takes. */
export type TicketMachine = { cards: boolean; coins: boolean };

/** One departure on a departure board. */
export type Departure = {
	/** The line of the trip, with whether its service is disrupted. */
	line: Pick<Line, 'id' | 'number' | 'type' | 'subtype' | 'vehicle_type' | 'on_demand'> & {
		disruption: boolean;
		disruption_url: string | null;
	};
	trip: {
		/** The trip's number within the line, such as "003-02". */
		service: string;
		gtfs_id: string;
		/** The day the trip starts on, such as "2026-12-12". */
		start_date: string;
		/** Where the trip ends: `short` names the place, `long` adds the way there. */
		headsign: { short: string; long: string };
		direction_id: number;
		route_variant_number: number;
		/** "LOW_FLOOR" or "HIGH_FLOOR" in the fixtures. */
		accessibility: string;
		/** A note on the trip by language; null when there is none. */
		note: LocalizedText | null;
	};
	departure_time: {
		/** The time the timetable gives. */
		scheduled: string;
		/** The time the vehicle is expected. */
		estimated: string;
		departing_now: boolean;
		/** Whether `estimated` comes from the vehicle, not only from the timetable. */
		real_time: boolean;
		canceled: boolean;
	};
	/** Whether the departure serves this post on request. */
	request_stop: boolean;
	/** The vehicle on the trip, with whether it is stuck; null when the API names none. */
	vehicle: {
		id: number;
		/** The fleet number, such as "10837". */
		number: string;
		model: string;
		low_floor: boolean;
		/** What the vehicle's ticket machine takes; null for some vehicles in the fixtures. */
		ticket_machine: TicketMachine | null;
		stuck: boolean;
	} | null;
};

/** The board of one post: the `data` of `GET /departure-boards/{post number}`. */
export type DepartureBoard = {
	stop: StopRef;
	departures: Departure[];
	/** Empty in the fixtures, so what a message looks like is not known yet. */
	messages: unknown[];
	updated_at: string;
};

/** A vehicle on the road, where it is and how late it is: an item of `GET /vehicles`. */
export type Vehicle = {
	/** The line the vehicle runs on. */
	line: Pick<Line, 'id' | 'number' | 'type' | 'subtype'>;
	vehicle: {
		id: number;
		/** "BUS" or "TRAM" in the fixtures. */
		type: string;
		/** The fleet number, such as "3604"; a coupled tram lists both cars, "133+167". */
		number: string;
		model: string;
		low_floor: boolean;
		/** What the vehicle's ticket machine takes; null for some vehicles in the fixtures. */
		ticket_machine: TicketMachine | null;
		passenger_counter: boolean;
		/** The operator's name, such as "Tramwaje Szczecińskie". */
		operator: string;
	};
	trip: {
		/** The trip's number within the line, such as "003-02". */
		service: string;
		/** Null when the trip has none. */
		gtfs_id: string | null;
		/** The day the trip starts on, such as "2026-12-12". */
		start_date: string;
		scheduled_start_time: string;
		/** Where the trip ends. */
		headsign: string;
		direction_id: number;
		route_variant_number: number;
		/** The number of the stop the vehicle is at on its trip; null when the API gives none. */
		current_stop_sequence: number | null;
	};
	previous_stop: StopRef;
	next_stop: StopRef;
	position: {
		latitude: number;
		longitude: number;
		/** Degrees clockwise from north; null when the API gives none. */
		bearing: number | null;
		velocity: number;
	};
	delay: { seconds: number; minutes: number };
	/** "NO_DATA_AVAILABLE" or "MANY_SEATS_AVAILABLE" in the fixtures. */
	occupancy_status: string;
	stuck: boolean;
	updated_at: string;
};

/** The route of a line: the whole answer of `GET /trajectories/{line id}`, as GeoJSON. */
export type Trajectory = {
	type: string;
	attributes: {
		line: Pick<Line, 'id' | 'number' | 'type' | 'subtype' | 'vehicle_type'>;
		updated_at: string;
	};
	/** One feature for each way the line runs. */
	features: {
		type: string;
		/** Which way of the line the feature draws. */
		properties: { route_variant_number: number; route_variant_type: string };
		geometry: {
			type: string;
			/** The points of the line, each a `[longitude, latitude]` pair. */
			coordinates: number[][];
		};
	}[];
};
