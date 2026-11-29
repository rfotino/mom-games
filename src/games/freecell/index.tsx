import type { GameProps } from '../../shared/types';
import { Table } from '../solitaire/Table';
export default function FreeCell(props: GameProps) { return <Table {...props} variant="freecell"/>; }

