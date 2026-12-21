/**
 * Bambu Studio's filament presets the studio prints with on the X2D (Elegoo and eSUN reels are
 * "Generic"), as what differs from the project template's filament (`X2D_ONE_FILAMENT`, Bambu PLA
 * Basic): one value per filament, or one per nozzle variant. Made with the print-lab
 * `bambu_config.build` from Bambu Studio 2.x's own profiles.
 */
// prettier-ignore
export const X2D_FILAMENT_PRESETS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {"Generic PLA @BBL X2D 0.4 nozzle":{"counter_coef_2":["0.008"],"counter_coef_3":["-0.041"],"counter_limit_max":["0.033"],"counter_limit_min":["-0.035"],"filament_change_length":["10"],"filament_cost":["20"],"filament_density":["1.24"],"filament_max_volumetric_speed":["12","12","12","12","12","12"],"filament_prime_volume":["45"],"filament_retraction_distances_when_cut":["nil","nil","nil","nil","nil","nil"],"filament_retraction_length":["nil","nil","nil","nil","nil","nil"],"filament_scarf_gap":["15%"],"filament_settings_id":["Generic PLA @BBL X2D 0.4 nozzle"],"filament_vendor":["Generic"],"filament_wipe":["nil","nil","nil","nil","nil","nil"],"filament_wipe_distance":["nil","nil","nil","nil","nil","nil"],"filament_z_hop_types":["nil","nil","nil","nil","nil","nil"],"hole_coef_2":["-0.008"],"hole_coef_3":["0.23415"],"hole_limit_max":["0.22"],"hole_limit_min":["0.088"],"impact_strength_z":["10.0"],"slow_down_layer_time":["8"],"supertack_plate_temp":["45"],"supertack_plate_temp_initial_layer":["45"]},"Generic PLA Silk @BBL X2D 0.4 nozzle":{"counter_coef_2":["0.008"],"counter_coef_3":["-0.041"],"counter_limit_max":["0.033"],"counter_limit_min":["-0.035"],"filament_change_length":["10"],"filament_cost":["20"],"filament_density":["1.24"],"filament_max_volumetric_speed":["7.5","7.5","7.5","7.5","7.5","7.5"],"filament_prime_volume":["45"],"filament_retraction_distances_when_cut":["nil","nil","nil","nil","nil","nil"],"filament_retraction_length":["0.5","0.5","0.5","0.5","0.5","0.5"],"filament_scarf_gap":["15%"],"filament_settings_id":["Generic PLA Silk @BBL X2D 0.4 nozzle"],"filament_vendor":["Generic"],"filament_wipe":["nil","nil","nil","nil","nil","nil"],"filament_wipe_distance":["nil","nil","nil","nil","nil","nil"],"filament_z_hop_types":["nil","nil","nil","nil","nil","nil"],"hole_coef_2":["-0.008"],"hole_coef_3":["0.23415"],"hole_limit_max":["0.22"],"hole_limit_min":["0.088"],"impact_strength_z":["10.0"],"slow_down_layer_time":["8"],"supertack_plate_temp":["35"],"supertack_plate_temp_initial_layer":["35"]}};

/** The preset for a filament: silk PLA by its name, else Generic PLA. */
export const filamentPreset = (name: string): string =>
  /silk/i.test(name)
    ? 'Generic PLA Silk @BBL X2D 0.4 nozzle'
    : 'Generic PLA @BBL X2D 0.4 nozzle';
