// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconUpload from '@mui/icons-material/FileUploadOutlined';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputLabel from '@mui/material/InputLabel';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import { type ChangeEvent, useRef, useState } from 'react';

export default function ImportCourseDialog({
	newCourse,
	compact = false,
}: {
	newCourse: (name: string, file: File) => void;
	/** Show an icon-only button (for narrow toolbars). */
	compact?: boolean;
}) {
	const nameRef = useRef();
	const [file, setFile] = useState(null);
	const [open, setOpen] = useState(false);
	const [creating, setCreating] = useState(false);
	const handleClickOpen = () => {
		setOpen(true);
	};
	const handleSelectFile = (e: ChangeEvent<HTMLInputElement>) => {
		setFile(e?.target?.files[0] ?? null);
	};
	const handleCreate = () => {
		if (!file) return;
		setCreating(true);
		// @ts-expect-error
		newCourse(nameRef?.current?.value || '', file);
		setOpen(false);
		setCreating(false);
	};
	const handleCancel = () => {
		setOpen(false);
	};

	return (
		<>
			{compact ? (
				<Tooltip title="Import GPX file">
					<IconButton aria-label="Import GPX file" onClick={handleClickOpen}>
						<IconUpload />
					</IconButton>
				</Tooltip>
			) : (
				<Button
					variant="outlined"
					startIcon={<IconUpload />}
					onClick={handleClickOpen}
					sx={{ whiteSpace: 'nowrap', '@media (pointer: coarse)': { minHeight: 44 } }}
				>
					Import GPX
				</Button>
			)}
			<Dialog open={open} onClose={handleCancel}>
				<DialogTitle>Import Course</DialogTitle>
				<DialogContent>
					<DialogContentText sx={{ maxWidth: '25em' }}>
						Leave the name blank to use the name in the file, or the file name if it has none.
					</DialogContentText>
					<Stack spacing={3}>
						<TextField
							autoFocus
							margin="dense"
							id="name"
							label="Course Name"
							fullWidth
							variant="standard"
							inputRef={nameRef}
							inputProps={{ maxLength: 200 }}
						/>
						<InputLabel htmlFor="import-file" hidden>
							<input
								id="import-file"
								name="import-file"
								type="file"
								accept=".gpx,.GPX,.gpx.gz,.GPX.gz"
								onChange={handleSelectFile}
							/>
							GPX
						</InputLabel>
					</Stack>
				</DialogContent>
				<DialogActions>
					<Button color="secondary" onClick={handleCancel}>
						Cancel
					</Button>
					<Button onClick={handleCreate} disabled={creating || !file}>
						Create
					</Button>
				</DialogActions>
			</Dialog>
		</>
	);
}
