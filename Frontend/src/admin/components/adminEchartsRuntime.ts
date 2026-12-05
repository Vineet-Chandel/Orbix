// Register only the chart types and components used by AdminEChart. This module
// is loaded on demand by a chart, never by public pages or admin sign-in.
import * as echarts from "echarts/core";
import {
    LineChart, BarChart, PieChart, RadarChart, HeatmapChart, FunnelChart,
    SankeyChart, ScatterChart, BoxplotChart, TreemapChart,
} from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent, RadarComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
    LineChart, BarChart, PieChart, RadarChart, HeatmapChart, FunnelChart,
    SankeyChart, ScatterChart, BoxplotChart, TreemapChart,
    GridComponent, TooltipComponent, LegendComponent, RadarComponent, VisualMapComponent, CanvasRenderer,
]);
export const init = echarts.init;
