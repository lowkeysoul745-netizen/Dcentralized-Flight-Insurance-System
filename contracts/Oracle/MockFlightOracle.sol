// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract MockFlightOracle {
    uint256 private immutable baseTimestamp;

    enum DelayCategory {
        OnTime,
        BelowThreshold,
        MinorDelay,
        ModerateDelay,
        SignificantDelay,
        SevereDelay,
        FullCompensation,
        Cancelled
    }

    struct FlightRecord {
        bytes32 flightId;
        string flightNumber;
        string origin;
        string destination;
        uint256 scheduledDep;
        uint256 actualDep;
        bool cancelled;
        string airline;
    }

    mapping(bytes32 => FlightRecord) public flights;
    bytes32[] public flightIds;

    constructor() {
        // Keep departures in the near future so demo claims can be tested quickly.
        baseTimestamp = block.timestamp + 30 seconds;

        _addFlight("AI202", "BOM", "DEL", "Air India", 0, false);
        _addFlight("6E441", "DEL", "BLR", "IndiGo", 0, false);
        _addFlight("SG101", "BLR", "HYD", "SpiceJet", 0, false);
        _addFlight("UK835", "MAA", "CCU", "Vistara", 0, false);
        _addFlight("IX302", "COK", "BOM", "Air Asia India", 0, false);

        _addFlight("AI505", "DEL", "JAI", "Air India", 45, false);
        _addFlight("6E881", "BLR", "PNQ", "IndiGo", 60, false);
        _addFlight("SG220", "HYD", "DEL", "SpiceJet", 80, false);

        _addFlight("UK501", "BOM", "GOI", "Vistara", 130, false);
        _addFlight("AI314", "CCU", "BLR", "Air India", 180, false);
        _addFlight("6E992", "DEL", "BOM", "IndiGo", 220, false);

        _addFlight("SG777", "BLR", "DEL", "SpiceJet", 250, false);
        _addFlight("AI890", "BOM", "CCU", "Air India", 300, false);
        _addFlight("UK109", "DEL", "MAA", "Vistara", 340, false);

        _addFlight("6E123", "HYD", "BLR", "IndiGo", 400, false);
        _addFlight("AI671", "GOI", "DEL", "Air India", 540, false);
        _addFlight("SG350", "BOM", "JAI", "SpiceJet", 690, false);

        _addFlight("UK888", "BLR", "BOM", "Vistara", 750, false);
        _addFlight("AI112", "DEL", "COK", "Air India", 900, false);
        _addFlight("6E007", "MAA", "BLR", "IndiGo", 1200, false);

        _addFlight("SG999", "CCU", "DEL", "SpiceJet", 1500, false);
        _addFlight("AI404", "BOM", "DEL", "Air India", 1800, false);
        _addFlight("6E000", "DEL", "BLR", "IndiGo", 0, true);
    }

    function _addFlight(
        string memory number_,
        string memory origin_,
        string memory destination_,
        string memory airline_,
        uint256 delayMinutes_,
        bool cancelled_
    ) internal {
        bytes32 id = keccak256(abi.encodePacked(number_));
        flights[id] = FlightRecord({
            flightId: id,
            flightNumber: number_,
            origin: origin_,
            destination: destination_,
            scheduledDep: baseTimestamp,
            actualDep: cancelled_ ? 0 : baseTimestamp + (delayMinutes_ * 60),
            cancelled: cancelled_,
            airline: airline_
        });
        flightIds.push(id);
    }

    function getFlightDelay(bytes32 flightId_)
        external
        view
        returns (uint256 delaySeconds, bool cancelled)
    {
        FlightRecord memory flight = flights[flightId_];
        require(flight.scheduledDep != 0, "Flight not found");

        if (flight.cancelled) {
            return (type(uint256).max, true);
        }

        if (flight.actualDep <= flight.scheduledDep) {
            return (0, false);
        }

        return (flight.actualDep - flight.scheduledDep, false);
    }

    function getDelayCategory(bytes32 flightId_)
        external
        view
        returns (DelayCategory)
    {
        FlightRecord memory flight = flights[flightId_];
        require(flight.scheduledDep != 0, "Flight not found");

        if (flight.cancelled) {
            return DelayCategory.Cancelled;
        }

        if (flight.actualDep <= flight.scheduledDep) {
            return DelayCategory.OnTime;
        }

        uint256 delaySeconds = flight.actualDep - flight.scheduledDep;
        uint256 hoursDelayed = delaySeconds / 3600;

        if (hoursDelayed < 2) {
            return DelayCategory.BelowThreshold;
        }
        if (hoursDelayed < 4) {
            return DelayCategory.MinorDelay;
        }
        if (hoursDelayed < 6) {
            return DelayCategory.ModerateDelay;
        }
        if (hoursDelayed < 12) {
            return DelayCategory.SignificantDelay;
        }
        if (hoursDelayed < 24) {
            return DelayCategory.SevereDelay;
        }
        return DelayCategory.FullCompensation;
    }

    function getFlightById(bytes32 flightId_)
        external
        view
        returns (FlightRecord memory)
    {
        FlightRecord memory flight = flights[flightId_];
        require(flight.scheduledDep != 0, "Flight not found");
        return flight;
    }

    function totalFlights() external view returns (uint256) {
        return flightIds.length;
    }
}
