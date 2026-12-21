// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconClose from '@mui/icons-material/Close';
import IconSearch from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import InputBase from '@mui/material/InputBase';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type L from 'leaflet';
import { type Place, searchPlaces } from 'lib/geocode';
import { type FormEvent, useEffect, useRef, useState } from 'react';

/**
 * A search button in the corner of the map that opens into a field for
 * finding a place or address.
 */
export default function PlaceSearch({
	map,
	onSelect,
}: {
	map: L.Map | null;
	/** Called with the place picked, or null when the search is closed. */
	onSelect: (place: Place | null) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<Place[] | null>(null);
	const [status, setStatus] = useState<'idle' | 'searching' | 'failed'>('idle');
	const abortRef = useRef<AbortController | null>(null);
	const openButtonRef = useRef<HTMLButtonElement>(null);
	const wasOpenRef = useRef(false);

	useEffect(() => () => abortRef.current?.abort(), []);
	// Closing puts the keyboard focus back where it was.
	useEffect(() => {
		if (wasOpenRef.current && !open) openButtonRef.current?.focus();
		wasOpenRef.current = open;
	}, [open]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		const text = query.trim();
		if (!text || status === 'searching') return;
		const abort = new AbortController();
		abortRef.current = abort;
		setStatus('searching');
		setResults(null);
		const b = map?.getBounds();
		try {
			const places = await searchPlaces(
				text,
				b && { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() },
				abort.signal
			);
			if (abort.signal.aborted) return;
			setResults(places);
			setStatus('idle');
		} catch (err) {
			if (abort.signal.aborted) return;
			console.warn('Place search failed:', err);
			setStatus('failed');
		}
	};

	const handleClose = () => {
		abortRef.current?.abort();
		setOpen(false);
		setQuery('');
		setResults(null);
		setStatus('idle');
		onSelect(null);
	};

	const handlePick = (place: Place) => {
		setResults(null);
		onSelect(place);
	};

	if (!open) {
		return (
			<Paper elevation={2} sx={{ position: 'absolute', top: 10, right: 10, zIndex: 1000 }}>
				<Tooltip title="Find a place or address">
					<IconButton
						ref={openButtonRef}
						aria-label="Find a place or address"
						onClick={() => setOpen(true)}
						sx={{ borderRadius: 1, '@media (pointer: coarse)': { width: 48, height: 48 } }}
					>
						<IconSearch />
					</IconButton>
				</Tooltip>
			</Paper>
		);
	}

	return (
		<Paper
			elevation={3}
			role="search"
			onKeyDown={(e) => e.key === 'Escape' && handleClose()}
			sx={{
				position: 'absolute',
				top: 10,
				right: 10,
				zIndex: 1001, // above the routing status
				width: { xs: 'calc(100% - 72px)', sm: 340 },
				maxHeight: 'calc(100% - 20px)',
				overflowY: 'auto',
			}}
		>
			<Box
				component="form"
				onSubmit={handleSubmit}
				sx={{ display: 'flex', alignItems: 'center', pl: 1.5, '@media (pointer: coarse)': { minHeight: 48 } }}
			>
				<InputBase
					autoFocus
					fullWidth
					value={query}
					onChange={(e) => setQuery(e.target.value)}
					placeholder="Place or address"
					inputProps={{ 'aria-label': 'Place or address', maxLength: 200, enterKeyHint: 'search' }}
				/>
				<IconButton type="submit" aria-label="Search" disabled={!query.trim() || status === 'searching'}>
					{status === 'searching' ? <CircularProgress size={20} /> : <IconSearch />}
				</IconButton>
				<IconButton aria-label="Close search" onClick={handleClose}>
					<IconClose />
				</IconButton>
			</Box>
			{results && results.length > 0 && (
				<List dense disablePadding aria-label="Places found" sx={{ borderTop: 1, borderColor: 'divider' }}>
					{results.map((place) => (
						<ListItemButton key={place.id} onClick={() => handlePick(place)} sx={{ minHeight: 48 }}>
							<ListItemText
								primary={place.name}
								secondary={place.address}
								primaryTypographyProps={{ noWrap: true, fontWeight: 500 }}
								secondaryTypographyProps={{ noWrap: true, title: place.address }}
							/>
						</ListItemButton>
					))}
				</List>
			)}
			<Typography
				variant="caption"
				component="p"
				role="status"
				color={status === 'failed' ? 'error.dark' : 'text.secondary'}
				sx={{ px: 1.5, pb: 1, pt: results?.length ? 1 : 0 }}
			>
				{status === 'failed'
					? 'Couldn’t search. Check your connection and try again.'
					: results?.length === 0
						? 'Nothing found. Try adding a town or country.'
						: 'What you search for is sent to OpenStreetMap.'}
			</Typography>
		</Paper>
	);
}
