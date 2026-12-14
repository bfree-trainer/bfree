// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconDelete from '@mui/icons-material/Delete';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { PersistedCourse } from 'lib/orm';
import { courseRepository } from 'lib/orm';
import { useEffect, useMemo, useState } from 'react';
import AutoSizer, { type Size } from 'react-virtualized-auto-sizer';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';

function renderRow(props: ListChildComponentProps) {
	const { data, index, style } = props;
	const course = data.courses[index];

	const deleteThis = () => {
		if (course) {
			courseRepository.delete(course.id);
			data.setLastDel(Date.now());
		}
	};

	return (
		<ListItem
			style={style}
			key={index}
			component="div"
			disablePadding
			secondaryAction={
				<Tooltip title="Delete course">
					<IconButton
						edge="end"
						aria-label={`Delete ${course?.name ?? 'course'}`}
						onClick={deleteThis}
						size="small"
					>
						<IconDelete fontSize="small" />
					</IconButton>
				</Tooltip>
			}
		>
			<ListItemButton
				onClick={() => {
					if (course) data.onSelectCourse(course);
				}}
				sx={{ overflow: 'hidden' }}
			>
				<ListItemText
					primary={course?.name || 'Couldn\u2019t load this course'}
					primaryTypographyProps={{
						noWrap: true,
						title: course?.name || undefined,
					}}
				/>
			</ListItemButton>
		</ListItem>
	);
}

export default function CourseList({
	height,
	changeId,
	onSelectCourse,
}: {
	height: string;
	changeId: number;
	onSelectCourse: (persistedCourse: PersistedCourse) => void;
}) {
	const [lastDel, setLastDel] = useState(0);
	// Courses live in browser storage: read them only after mounting, so the
	// server-rendered HTML (no courses) matches the first client render.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: lastDel and changeId signal storage changes.
	const courses = useMemo(() => (mounted ? courseRepository.findAll() : []), [mounted, lastDel, changeId]);

	return (
		<Box sx={{ width: '100%', height }}>
			{courses.length === 0 ? (
				<Typography variant="body2" sx={{ py: 1, px: 2 }} color="text.secondary">
					No saved courses yet. Plan a route or import a GPX file, then save it.
				</Typography>
			) : (
				<AutoSizer>
					{(size: Size) => (
						<FixedSizeList
							height={size.height}
							width={size.width}
							itemSize={46}
							itemCount={courses.length}
							overscanCount={5}
							itemData={{ courses, setLastDel, onSelectCourse }}
						>
							{renderRow}
						</FixedSizeList>
					)}
				</AutoSizer>
			)}
		</Box>
	);
}
